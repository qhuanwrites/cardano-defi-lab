import { SLOT_CONFIG_NETWORK, unixTimeToEnclosingSlot } from '@meshsdk/core';
console.log(JSON.stringify(SLOT_CONFIG_NETWORK.preview));
const now=Date.now();
console.log('now',now, 'slot', unixTimeToEnclosingSlot(now, SLOT_CONFIG_NETWORK.preview));
