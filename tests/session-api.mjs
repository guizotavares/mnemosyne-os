// Checks the deployed API of a disposable local project with a bootstrapped Director.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const {
  MN_TEST_URL: url,
  MN_TEST_KEY: key,
  MN_TEST_EMAIL: email,
  MN_TEST_PASSWORD: password,
} = process.env;
if (
  !url ||
  !key ||
  !email ||
  !password ||
  !["localhost", "127.0.0.1"].includes(new URL(url).hostname)
) {
  throw new Error(
    "Configure os dados da mesa de teste local conforme INSTALL.md.",
  );
}
const client = () =>
  createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
const director = client();
async function ok(result) {
  const { data, error } = await result;
  if (error) throw new Error(error.message);
  return data;
}
const call = (who, action, arg) =>
  who.functions.invoke("mesa", { body: { action, ...arg } });

await ok(director.auth.signInWithPassword({ email, password }));
const request = (who, p_action, p_id, p_data = {}) =>
  who.rpc("session_action", { p_action, p_id, p_data });
const episode = randomUUID(),
  test = randomUUID(),
  players = Array.from({ length: 5 }, () => client());
const people = await Promise.all(players.map(async (who, i) => {
  const character = await ok(
    director.rpc("create_character", {
      p_name: "Visitante " + i + " " + randomUUID().slice(0, 5),
    }),
  );
  await ok(who.auth.signInAnonymously());
  const { token } = await ok(call(director, "issue", { character }));
  await ok(call(who, "redeem", { token }));
  return character;
}));
const data = { people, name: "Evacuação", number: 42 };
const state = async (who) =>
  (await ok(who.rpc("session_view", { p_archive: true }))).tests.find((t) =>
    t.id === test
  );
await ok(request(director, "episode", episode, data));
try {
  const participant = await ok(players[0].rpc("session_sync"));
  assert.deepEqual(participant.recent, []);
  assert.ok(
    (await ok(director.rpc("session_sync"))).recent.includes(people[0]),
  );
  const notes = (client, p_before, p_notes) =>
    client.rpc("episode_notes", { p_id: episode, p_before, p_notes });
  assert.ok((await notes(players[0], "", "Intruso")).error);
  await ok(notes(director, "", "Rascunho privado"));
  assert.equal((await notes(director, "", "Outra cópia")).error.code, "40001");
  assert.ok(
    !JSON.stringify(await ok(players[0].rpc("session_sync"))).includes(
      "Rascunho privado",
    ),
  );
  const testData = { description: "Evacuação" };
  await ok(request(director, "test", test, testData));
  await ok(request(director, "test", test, testData));
  assert.ok((await request(players[0], "end", test)).error);
  assert.ok((await request(director, "plan", randomUUID(), { test })).error);
  assert.equal((await state(players[4])).entries.length, 5);
  const results = await Promise.all(players.map(async (who) => {
    const packet = {
      request: randomUUID(),
      params: { step: "mnemosyne", count: 6, bet: false, expected: 0 },
    };
    await ok(
      request(who, "plan", packet.request, {
        test,
        label: "Foco · Tecnologia",
      }),
    );
    const { event } = await ok(call(who, "roll", packet));
    assert.equal(event.test_id, test);
    assert.equal(event.episode_id, episode);
    assert.equal((await ok(call(who, "roll", packet))).event.id, event.id);
    assert.equal(
      (await ok(
        who.rpc("my_roll_receipt", {
          p_request: packet.request,
          p_params: packet.params,
        }),
      )).id,
      event.id,
    );
    assert.ok((await request(who, "plan", randomUUID(), { test })).error);
    return event;
  }));
  assert.equal(new Set(results.map((x) => x.roll_id)).size, 5);
  const reroll = (i, j) =>
    call(players[i], "roll", {
      request: randomUUID(),
      params: {
        expected: results[i].seq,
        step: "free",
        roll: results[j].roll_id,
      },
    });
  assert.ok((await reroll(1, 0)).error);
  const both = await Promise.all([reroll(0, 0), reroll(1, 1)]);
  for (const r of both) if (!r.error) assert.equal(r.data.event.test_id, test);
  console.log("Rerrolagens permitidas", both.filter((r) => !r.error).length);
  await ok(request(players[2], "complete", test));
  const unrelated = await ok(
    call(players[2], "roll", {
      request: randomUUID(),
      params: { step: "d6", count: 1, expected: results[2].seq },
    }),
  );
  assert.equal(unrelated.event.test_id, null);
  assert.equal(
    (await state(director)).entries.find((e) => e.id === people[2]).event.id,
    results[2].id,
  );
  const spin = randomUUID();
  await ok(
    players[4].rpc("roulette_ready", {
      p_id: spin,
      p_cancel: false,
      p_amount: 2,
    }),
  );
  const [roulette, during] = await Promise.all([
    ok(
      call(players[4], "roll", {
        request: spin,
        params: { step: "roulette", count: 2, expected: results[4].seq },
      }),
    ),
    ok(
      call(players[3], "roll", {
        request: randomUUID(),
        params: { step: "coin", expected: results[3].seq },
      }),
    ),
  ]);
  assert.equal(roulette.event.test_id, null);
  assert.equal(during.event.test_id, null);
  assert.equal(
    (await state(players[1])).entries.find((e) => e.id === people[4]).event.id,
    results[4].id,
  );
  console.log(
    "PASS presença, notas privadas, concorrência, roleta e moeda durante o teste",
  );
  await ok(request(director, "end", test));
  assert.ok((await state(players[4])).ended);
  const other = randomUUID();
  await ok(request(director, "test", other, testData));
  await ok(request(director, "cancel", other));
  assert.ok(
    (await ok(director.rpc("session_view", { p_archive: true }))).tests.find(
      (t) => t.id === other,
    ).cancelled,
  );
  console.log(
    "PASS 5 participantes, recibos, permissões, jogada avulsa, encerramento e cancelamento",
  );
} finally {
  await ok(
    director.rpc("episode_notes", {
      p_id: episode,
      p_before: "Rascunho privado",
      p_notes: "Privado",
      p_close: true,
    }),
  );
}
assert.equal(
  (await ok(players[0].rpc("session_view"))).episodes[0].notes,
  undefined,
);
assert.ok((await players[0].rpc("export_game")).error);
const p_copy = await ok(director.rpc("export_game"));
const restore = (p_before) =>
  director.rpc("restore_game", { p_copy, p_before });
assert.ok((await ok(restore(null))).characters >= 5);
const guard = await ok(director.rpc("export_game"));
await ok(restore(guard.id));
assert.ok((await restore(guard.id)).error);
console.log(
  "PASS prévia, cópia preventiva, restauração e proteção contra repetição",
);
