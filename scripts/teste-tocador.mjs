// Confere se o tocador do Discord aguenta áudio que chega aos poucos, com pausas. Uso: node scripts/teste-tocador.mjs
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { setTimeout as esperar } from 'node:timers/promises';
import { AudioPlayerStatus, NoSubscriberBehavior, StreamType, createAudioPlayer, createAudioResource } from '@discordjs/voice';

const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play, maxMissedFrames: 200 } });
const audio = async function* () { for (let i = 0; i < 3; i++) { await esperar(600); yield Buffer.alloc(3840 * 25, 1); } }; // 3 x 0,5 s
const r = createAudioResource(Readable.from(audio(), { objectMode: false }), { inputType: StreamType.Raw });
player.play(r);
while (player.state.status !== AudioPlayerStatus.Idle) await esperar(20);
console.log('tocou', r.playbackDuration, 'ms');
assert(r.playbackDuration >= 1480);
