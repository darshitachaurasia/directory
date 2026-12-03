import { DatabaseSync } from 'node:sqlite';
import { openMongo, sqlitePath } from '../src/storage.js';

const source = new DatabaseSync(sqlitePath(), {readOnly:true});
try {
  const {client, users} = await openMongo();
  try {
    let imported = 0;
    for (const row of source.prepare('SELECT * FROM users ORDER BY id').iterate()) {
      const {id, draft, published, ...user} = row;
      const result = await users.updateOne({email:user.email}, {$setOnInsert:{
        ...user,
        draft:JSON.parse(draft),
        published: user.consent && published ? JSON.parse(published) : null
      }}, {upsert:true});
      imported += result.upsertedCount;
    }
    console.log('Imported ' + imported + ' accounts and their profiles. Sign in again after switching databases.');
  } finally {
    await client.close();
  }
} finally {
  source.close();
}

