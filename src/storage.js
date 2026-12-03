import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { normalizeHiddenFields, publicFields, seeds } from './profiles.js';

const clientPromiseKey = Symbol.for('buildemics.mongoClientPromise');
const dbName = () => process.env.MONGODB_DB_NAME || 'buildemics_directory';

function cachedClient(uri) {
  if (globalThis[clientPromiseKey]) return globalThis[clientPromiseKey];
  const promise = new MongoClient(uri, {serverSelectionTimeoutMS:8000}).connect();
  globalThis[clientPromiseKey] = promise;
  promise.then(undefined, () => {
    if (globalThis[clientPromiseKey] === promise) delete globalThis[clientPromiseKey];
  });
  return promise;
}

function visibilityFromHiddenFields(hiddenFields) {
  return Object.fromEntries(publicFields.map(field => [field, !hiddenFields.includes(field)]));
}

function appUser(record) {
  if (!record) return null;
  const {_id, draftProfile, publishedProfile, ...user} = record;
  return {
    ...user,
    id:_id,
    draft:JSON.stringify(draftProfile || {}),
    published:publishedProfile ? JSON.stringify(publishedProfile) : null
  };
}

function seedDocument(seed) {
  const {slug, featured, sample, ...profile} = seed;
  return {slug, featured:Boolean(featured), sample:Boolean(sample), profile};
}

async function seedProfile(collection, seed) {
  const document = seedDocument(seed);
  try {
    await collection.updateOne({slug:document.slug}, {$setOnInsert:document}, {upsert:true});
  } catch (error) {
    if (error.code !== 11000) throw error;
    if (!await collection.findOne({slug:document.slug}, {projection:{_id:1}})) throw error;
  }
}

function openMemoryStorage() {
  const users = new Map();
  const emails = new Map();
  const slugs = new Set();
  const sessions = new Map();
  const profiles = new Map(seeds.map(seed => [seed.slug, seedDocument(seed)]));
  const userById = id => users.get(String(id));

  return {
    name:'In-memory test store',
    publicProfiles:async () => [
      ...[...profiles.values()].map(({slug, featured, sample, profile}) => ({
        slug, featured, sample, published:JSON.stringify(profile), visibility:null
      })),
      ...[...users.values()]
        .filter(user => user.consent && user.publishedProfile)
        .map(user => ({
          slug:user.slug, featured:user.featured,
          published:JSON.stringify(user.publishedProfile), visibility:user.visibility
        }))
    ],
    findAccount:async email => appUser(users.get(emails.get(email))),
    createAccount:async account => {
      if (emails.has(account.email) || slugs.has(account.slug)) return null;
      const id = randomUUID();
      const user = {
        ...account, _id:id, consent:false, featured:false,
        visibility:visibilityFromHiddenFields(['school']),
        draftProfile:{}, publishedProfile:null, lastGenerationAt:0
      };
      users.set(id, user);
      emails.set(account.email, id);
      slugs.add(account.slug);
      return id;
    },
    sessionUser:async (token, now) => {
      const session = sessions.get(token);
      return session && session.expiresAt > now ? appUser(userById(session.userId)) : null;
    },
    createSession:async (token, id, expires) => {
      sessions.set(token, {userId:String(id), expiresAt:expires});
    },
    deleteSession:async token => sessions.delete(token) ? 1 : 0,
    claimGeneration:async (id, now, cutoff) => {
      const user = userById(id);
      if (!user || user.lastGenerationAt >= cutoff) return 0;
      user.lastGenerationAt = now;
      return 1;
    },
    replaceDraft:async (id, oldDraft, draft) => {
      const user = userById(id);
      if (!user || JSON.stringify(user.draftProfile) !== oldDraft) return 0;
      user.draftProfile = JSON.parse(draft);
      return 1;
    },
    setConsent:async (id, enabled) => {
      const user = userById(id);
      if (!user) return 0;
      user.consent = Boolean(enabled);
      if (!enabled) user.publishedProfile = null;
      return 1;
    },
    unpublish:async id => {
      const user = userById(id);
      if (!user) return 0;
      user.publishedProfile = null;
      return 1;
    },
    saveDraft:async (id, draft, hiddenFields, published) => {
      const user = userById(id);
      if (!user) return 0;
      user.draftProfile = JSON.parse(draft);
      user.visibility = visibilityFromHiddenFields(hiddenFields);
      user.publishedProfile = user.consent && published ? JSON.parse(published) : null;
      return 1;
    },
    publish:async (id, draft, hiddenFields, published) => {
      const user = userById(id);
      if (!user || !user.consent) return 0;
      user.draftProfile = JSON.parse(draft);
      user.visibility = visibilityFromHiddenFields(hiddenFields);
      user.publishedProfile = JSON.parse(published);
      return 1;
    },
    feature:async (email, value) => {
      const user = users.get(emails.get(email));
      if (!user) return 0;
      user.featured = Boolean(value);
      return 1;
    }
  };
}

export async function openMongo() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Set MONGODB_URI to connect to MongoDB.');
  try {
    const client = await cachedClient(uri);
    const db = client.db(dbName());
    const users = db.collection('users');
    const sessions = db.collection('sessions');
    const profiles = db.collection('profiles');
    await Promise.all([
      users.createIndexes([
        {key:{email:1}, unique:true},
        {key:{slug:1}, unique:true},
        {key:{consent:1}}
      ]),
      sessions.createIndex({expiresAt:1}, {expireAfterSeconds:0}),
      profiles.createIndex({slug:1}, {unique:true})
    ]);
    await Promise.all(seeds.map(seed => seedProfile(profiles, seed)));
    return {client, users, sessions, profiles};
  } catch (error) {
    if (error.message === 'Set MONGODB_URI to connect to MongoDB.') throw error;
    throw new Error('MongoDB setup failed (' + (error.codeName || error.name) + '). Check the connection and database permissions.');
  }
}

export async function openStorage() {
  if (!process.env.MONGODB_URI && process.env.NODE_ENV === 'test') return openMemoryStorage();
  if (!process.env.MONGODB_URI) throw new Error('Set MONGODB_URI to connect to MongoDB.');
  const {users, sessions, profiles} = await openMongo();
  const update = async (filter, changes) => (await users.updateOne(filter, {$set:changes})).matchedCount;

  return {
    name:'MongoDB Atlas',
    publicProfiles:async () => {
      const [examples, records] = await Promise.all([
        profiles.find({sample:true}, {projection:{_id:0, slug:1, featured:1, sample:1, profile:1}}).toArray(),
        users.find(
          {consent:true, publishedProfile:{$type:'object'}},
          {projection:{_id:0, slug:1, featured:1, publishedProfile:1, visibility:1}}
        ).toArray()
      ]);
      return [
        ...examples.map(item => ({
          slug:item.slug, featured:item.featured, sample:item.sample,
          published:JSON.stringify(item.profile), visibility:null
        })),
        ...records.map(item => ({
          slug:item.slug, featured:item.featured,
          published:JSON.stringify(item.publishedProfile), visibility:item.visibility
        }))
      ];
    },
    findAccount:async email => appUser(await users.findOne({email})),
    createAccount:async account => {
      try {
        const result = await users.insertOne({
          ...account,
          consent:false,
          featured:false,
          visibility:visibilityFromHiddenFields(['school']),
          draftProfile:{},
          publishedProfile:null,
          lastGenerationAt:0
        });
        return result.insertedId;
      } catch (error) {
        if (error.code === 11000) return null;
        throw error;
      }
    },
    sessionUser:async (token, now) => {
      const session = await sessions.findOne({_id:token, expiresAt:{$gt:new Date(now)}});
      return session ? appUser(await users.findOne({_id:session.userId})) : null;
    },
    createSession:(token, id, expires) => sessions.insertOne({
      _id:token, userId:id, expiresAt:new Date(expires)
    }),
    deleteSession:token => sessions.deleteOne({_id:token}),
    claimGeneration:(id, now, cutoff) => update(
      {_id:id, lastGenerationAt:{$lt:cutoff}},
      {lastGenerationAt:now}
    ),
    replaceDraft:(id, oldDraft, draft) => update(
      {_id:id, draftProfile:JSON.parse(oldDraft)},
      {draftProfile:JSON.parse(draft)}
    ),
    setConsent:(id, enabled) => update(
      {_id:id},
      {consent:Boolean(enabled), ...(!enabled ? {publishedProfile:null} : {})}
    ),
    unpublish:id => update({_id:id}, {publishedProfile:null}),
    saveDraft:async (id, draft, hiddenFields, published) => (await users.updateOne({_id:id}, [{
      $set:{
        draftProfile:{$literal:JSON.parse(draft)},
        visibility:{$literal:visibilityFromHiddenFields(hiddenFields)},
        publishedProfile:{$cond:[
          {$eq:['$consent',true]},
          {$literal:published ? JSON.parse(published) : null},
          null
        ]}
      }
    }])).matchedCount,
    publish:(id, draft, hiddenFields, published) => update(
      {_id:id, consent:true},
      {
        draftProfile:JSON.parse(draft),
        visibility:visibilityFromHiddenFields(hiddenFields),
        publishedProfile:JSON.parse(published)
      }
    ),
    feature:(email, value) => update({email}, {featured:Boolean(value)})
  };
}
