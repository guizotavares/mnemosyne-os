import test from 'node:test';
import assert from 'node:assert/strict';
import {uniformIndex,flipCoin} from '../supabase/functions/mesa/random.ts';
import {uniformD6} from '../supabase/functions/mesa/engine.ts';
for(const size of [2,6])test(`Todos os bytes aceitos têm distribuição exatamente uniforme: ${size} resultados`,()=>{const limit=256-256%size,counts=Array(size).fill(0);for(let b=0;b<limit;b++)counts[uniformIndex(size,()=>b)]++;assert.deepEqual(counts,Array(size).fill(limit/size));});
test('Rejeita os quatro bytes enviesados no D6 e consome outra amostra',()=>{const seq=[252,253,254,255,5];let i=0;assert.equal(uniformIndex(6,()=>seq[i++]),5);assert.equal(i,5);});
test('Moeda aceita ambos os extremos de byte',()=>{assert.equal(uniformIndex(2,()=>254),0);assert.equal(uniformIndex(2,()=>255),1);});
test('Rejeita fonte ou intervalo inválido, sem fallback enviesado',()=>{for(const v of [-1,256,NaN,1.5])assert.throws(()=>uniformIndex(6,()=>v));assert.throws(()=>uniformIndex(0));});
test('Resultados em intervalo com Web Crypto real',()=>{for(let i=0;i<10000;i++){assert.ok([1,2,3,4,5,6].includes(uniformD6()));assert.ok(['cara','coroa'].includes(flipCoin()));}});
