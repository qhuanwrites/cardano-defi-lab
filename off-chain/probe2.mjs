import { MeshWallet } from '@meshsdk/core';
const a = MeshWallet.brew(true);
console.log('type', typeof a, Array.isArray(a), a.length);
console.log(JSON.stringify(a).slice(0,200));
