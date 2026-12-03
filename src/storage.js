import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MongoClient } from 'mongodb';

export const sqlitePath = () => resolve(process.env.DATA_DIR || 'data', 'directory.sqlite');

function openSqlite() {
  mkdirSync(dirname(sqlitePath()), {recursive:true});
  const db = new DatabaseSync(sqlitePath());
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, password TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL, consent INTEGER DEFAULT 0, featured INTEGER DEFAULT 0,
      hide_school INTEGER DEFAULT 1, hidden_fields TEXT NOT NULL DEFAULT '[]',
      draft TEXT DEFAULT '{}', published TEXT, last_generation INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL
    );
  `);
  if (!db.prepare('PRAGMA table_info(users)').all().some(column => column.name === 'hidden_fields')) {
    db.exec("ALTER TABLE users ADD COLUMN hidden_fields TEXT NOT NULL DEFAULT '[]'");
  }
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args).changes;
  return {
    name: 'SQLite',
    close: () => db.close(),
    publicProfiles: () => db.prepare(
      'SELECT slug, featured, published, hidden_fields, hide_school FROM users WHERE consent=1 AND published IS NOT NULL'
    ).all(),
    findAccount: email => one('SELECT * FROM users WHERE email=?', email),
    createAccount: ({email, salt, password, slug}) => {
      const result = db.prepare('INSERT OR IGNORE INTO users(email,salt,password,slug) VALUES(?,?,?,?)').run(email,salt,password,slug);
      return result.changes ? result.lastInsertRowid : null;
    },
    sessionUser: (token, now) => one(
      'SELECT users.* FROM sessions JOIN users ON users.id=sessions.user_id WHERE token=? AND expires>?', token, now),
    createSession: (token, id, expires, now) => {
      run('DELETE FROM sessions WHERE expires<=?', now);
      run('INSERT INTO sessions VALUES(?,?,?)', token,id,expires);
    },
    deleteSession: token => run('DELETE FROM sessions WHERE token=?', token),
    claimGeneration: (id, now, cutoff) => run('UPDATE users SET last_generation=? WHERE id=? AND last_generation<?', now,id,cutoff),
    replaceDraft: (id, oldDraft, draft) => run('UPDATE users SET draft=? WHERE id=? AND draft=?', draft,id,oldDraft),
    setConsent: (id, enabled) => run('UPDATE users SET consent=?, published=CASE WHEN ? THEN published ELSE NULL END WHERE id=?', +enabled,+enabled,id),
    unpublish: id => run('UPDATE users SET published=NULL WHERE id=?', id),
    saveDraft: (id, draft, hiddenFields, published) => run(
      'UPDATE users SET draft=?, hide_school=?, hidden_fields=?, published=? WHERE id=?',
      draft,+hiddenFields.includes('school'),JSON.stringify(hiddenFields),published,id
    ),
    publish: (id, draft, hiddenFields, published) => run(
      'UPDATE users SET draft=?, hide_school=?, hidden_fields=?, published=? WHERE id=? AND consent=1',
      draft,+hiddenFields.includes('school'),JSON.stringify(hiddenFields),published,id
    ),
    feature: (email, value) => run('UPDATE users SET featured=? WHERE email=?', value,email)
  };
}

export async function openMongo() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Set MONGODB_URI to connect to MongoDB.');
  let client;
  try {
    client = new MongoClient(uri, {serverSelectionTimeoutMS: 8000});
    await client.connect();
    const db = client.db(process.env.MONGODB_DB || 'buildemics');
    const users = db.collection('users');
    const sessions = db.collection('sessions');
    await users.createIndexes([
      {key:{email:1}, unique:true},
      {key:{slug:1}, unique:true},
      {key:{consent:1}}
    ]);
    await sessions.createIndex({expires:1}, {expireAfterSeconds:0});
    return {client, users, sessions};
  } catch (error) {
    await client?.close();
    throw new Error('MongoDB setup failed (' + (error.codeName || error.name) + '). Check the connection and database permissions.');
  }
}

function appUser(record) {
  if (!record) return null;
  const {_id, draft, published, ...user} = record;
  return {...user, id:_id, draft:JSON.stringify(draft), published:published && JSON.stringify(published)};
}

export async function openStorage() {
  if (!process.env.MONGODB_URI) return openSqlite();
  const {client, users, sessions} = await openMongo();
  const update = async (filter, changes) => (await users.updateOne(filter, {$set:changes})).matchedCount;
  return {
    name: 'MongoDB',
    close: () => client.close(),
    publicProfiles: async () => (await users.find(
      {consent:1, published:{$type:'object'}},
      {projection:{_id:0, slug:1, featured:1, published:1, hidden_fields:1, hide_school:1}}
    ).toArray()).map(profile => ({...profile, published:JSON.stringify(profile.published)})),
    findAccount: async email => appUser(await users.findOne({email})),
    createAccount: async account => {
      try {
        const result = await users.insertOne({
          ...account, consent:0, featured:0, hide_school:1, hidden_fields:[], draft:{}, published:null, last_generation:0
        });
        return result.insertedId;
      } catch (error) {
        if (error.code === 11000) return null;
        throw error;
      }
    },
    sessionUser: async (token, now) => {
      const session = await sessions.findOne({_id:token, expires:{$gt:new Date(now)}});
      return session ? appUser(await users.findOne({_id:session.user_id})) : null;
    },
    createSession: (token, id, expires) => sessions.insertOne({_id:token, user_id:id, expires:new Date(expires)}),
    deleteSession: token => sessions.deleteOne({_id:token}),
    claimGeneration: (id, now, cutoff) => update({_id:id, last_generation:{$lt:cutoff}}, {last_generation:now}),
    replaceDraft: (id, oldDraft, draft) => update({_id:id, draft:JSON.parse(oldDraft)}, {draft:JSON.parse(draft)}),
    setConsent: (id, enabled) => update({_id:id}, {consent:+enabled, ...(enabled ? {} : {published:null})}),
    unpublish: id => update({_id:id}, {published:null}),
    saveDraft: (id, draft, hiddenFields, published) => update({_id:id}, {
      draft:JSON.parse(draft), hide_school:+hiddenFields.includes('school'),
      hidden_fields:hiddenFields, published:published ? JSON.parse(published) : null
    }),
    publish: (id, draft, hiddenFields, published) => update({_id:id, consent:1}, {
      draft:JSON.parse(draft), hide_school:+hiddenFields.includes('school'),
      hidden_fields:hiddenFields, published:JSON.parse(published)
    }),
    feature: (email, value) => update({email}, {featured:value})
  };
}

