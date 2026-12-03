import { MongoClient } from 'mongodb';

const [email, status] = process.argv.slice(2);
if (!email || !['on', 'off'].includes(status)) {
  console.error('Usage: node feature.js <account-email> <on|off>');
  process.exit(2);
}

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error('Set MONGODB_URI to connect to MongoDB.');
  process.exitCode = 1;
} else {
  const client = new MongoClient(uri);
  try {
    await client.connect();
    const result = await client.db(process.env.MONGODB_DB_NAME || 'buildemics_directory')
      .collection('users')
      .updateOne({email:email.trim().toLowerCase()}, {$set:{featured:status === 'on'}});
    if (!result.matchedCount) {
      console.error('Account not found.');
      process.exitCode = 1;
    } else {
      console.log('Buildemics Researcher badge ' + (status === 'on' ? 'enabled.' : 'disabled.'));
    }
  } catch (error) {
    console.error('MongoDB feature update failed:', error.message);
    process.exitCode = 1;
  } finally {
    await client.close();
  }
}

