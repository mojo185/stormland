// Kleine kennismakingsserver om online spelen lokaal te testen: open het spel met ?relay=ws://localhost:8787
import { createWsRelayServer } from '@trystero-p2p/ws-relay/server';
const s = createWsRelayServer({ port: Number(process.env.PORT ?? 8787) });
await s.ready;
console.log('Relay luistert op', s.address());
