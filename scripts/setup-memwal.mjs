#!/usr/bin/env node
/**
 * Setup MemWal account — run once to get MEMWAL_ACCOUNT_ID and MEMWAL_DELEGATE_KEY
 * Usage: node scripts/setup-memwal.mjs
 */

import { createAccount, generateDelegateKey, addDelegateKey } from '@mysten-incubation/memwal/account';

const PACKAGE_ID  = '0xcf6ad755a1cdff7217865c796778fabe5aa399cb0cf2eba986f4b582047229c6';
const REGISTRY_ID = '0xe80f2feec1c139616a86c9f71210152e2a7ca552b20841f2e192f99f75864437';
const SUI_PRIVATE_KEY = process.env.SUI_PRIVATE_KEY; // suiprivkey1...

if (!SUI_PRIVATE_KEY) {
  console.error('ERROR: set SUI_PRIVATE_KEY=suiprivkey1... before running');
  process.exit(1);
}

console.log('1. Generating delegate keypair...');
const delegate = await generateDelegateKey();
console.log('   privateKey:', delegate.privateKey);
console.log('   suiAddress:', delegate.suiAddress);

console.log('\n2. Creating MemWal account on-chain (testnet)...');
const account = await createAccount({
  packageId: PACKAGE_ID,
  registryId: REGISTRY_ID,
  suiPrivateKey: SUI_PRIVATE_KEY,
  suiNetwork: 'testnet',
});
console.log('   accountId:', account.accountId);
console.log('   owner:    ', account.owner);
console.log('   digest:   ', account.digest);

console.log('\n3. Adding delegate key to account...');
const added = await addDelegateKey({
  packageId: PACKAGE_ID,
  accountId: account.accountId,
  publicKey: delegate.publicKey,
  label: 'codemind-server',
  suiPrivateKey: SUI_PRIVATE_KEY,
  suiNetwork: 'testnet',
});
console.log('   digest:', added.digest);

console.log('\n=== Add these to your .env ===');
console.log(`MEMWAL_DELEGATE_KEY=${delegate.privateKey}`);
console.log(`MEMWAL_ACCOUNT_ID=${account.accountId}`);
