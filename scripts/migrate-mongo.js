import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { openMongo } from '../src/storage.js';
import { normalizeHiddenFields, publicFields } from '../src/profiles.js';

const sourcePath = resolve(process.env.SQLITE_SOURCE || 'data/directory.sqlite');
const source = new DatabaseSync(sourcePath, {readOnly:true});
try {
  const {client, users, sessions} = await openMongo();
  try {
    let imported = 0;
    const userIds = new Map();
    for (const row of source.prepare('SELECT * FROM users ORDER BY id').iterate()) {
      const hiddenFields = normalizeHiddenFields(row.hidden_fields || '[]');
      if (row.hide_school && !hiddenFields.includes('school')) hiddenFields.push('school');
      const result = await users.updateOne({email:row.email}, {$setOnInsert:{
        email:row.email,
        salt:row.salt,
        password:row.password,
        slug:row.slug,
        consent:Boolean(row.consent),
        featured:Boolean(row.featured),
        visibility:Object.fromEntries(publicFields.map(field => [field, !hiddenFields.includes(field)])),
        draftProfile:JSON.parse(row.draft || '{}'),
        publishedProfile:row.consent && row.published ? JSON.parse(row.published) : null,
        lastGenerationAt:Number(row.last_generation) || 0
      }}, {upsert:true});
      imported += result.upsertedCount;
      const user = await users.findOne({email:row.email}, {projection:{_id:1}});
      if (user) userIds.set(row.id, user._id);
    }
    let importedSessions = 0;
    const activeSessions = source.prepare(
      'SELECT sessions.token, sessions.expires, users.id AS user_id FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.expires>?'
    ).iterate(Date.now());
    for (const session of activeSessions) {
      const userId = userIds.get(session.user_id);
      if (!userId) continue;
      const result = await sessions.updateOne({_id:session.token}, {$setOnInsert:{
        userId, expiresAt:new Date(session.expires)
      }}, {upsert:true});
      importedSessions += result.upsertedCount;
    }
    console.log('Imported ' + imported + ' accounts and ' + importedSessions + ' active sessions from ' + sourcePath + '.');
  } finally {
    await client.close();
  }
} finally {
  source.close();
}

