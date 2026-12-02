// Suivi des appels RPC en erreur : seuls les vrais problèmes de base
// ou d'API sont signalés, et l'appelant reçoit la réponse intacte.

import assert from "node:assert/strict";
import { test } from "node:test";

import { shouldReportRpcError, watchRpcErrors } from "../../src/rpcErrors.js";

test("refus du jeu et coupures réseau ignorés, problèmes d'API signalés", () => {
  assert.equal(shouldReportRpcError(null), false);
  assert.equal(shouldReportRpcError({ message: "Not yet", code: "P0001" }), false);
  assert.equal(shouldReportRpcError({ message: "JWT expired", code: "PGRST301" }), false);
  assert.equal(shouldReportRpcError({ message: "TypeError: Failed to fetch" }), false);
  // le cas du calendrier : deux versions de la fonction
  assert.equal(shouldReportRpcError({ message: "Could not choose the best candidate function", code: "PGRST203" }), true);
  assert.equal(shouldReportRpcError({ message: "function does not exist", code: "42883" }), true);
  assert.equal(shouldReportRpcError({ message: "permission denied", code: "42501" }), true);
});

// faux client : rpc() renvoie un objet « thenable » comme supabase-js
function fakeClient(result) {
  return {
    rpc(fn) {
      return {
        fn,
        then(onFulfilled, onRejected) {
          return Promise.resolve(result).then(onFulfilled, onRejected);
        },
      };
    },
  };
}

test("watchRpcErrors : signale l'échec, rend la réponse telle quelle", async () => {
  const error = { message: "ambiguous", code: "PGRST203" };
  const client = fakeClient({ data: null, error });
  const seen = [];
  watchRpcErrors(client, (fn, err) => seen.push([fn, err.code]));

  const { error: received } = await client.rpc("set_protocol_advent", { p_day: 1 });
  assert.equal(received, error);
  assert.deepEqual(seen, [["set_protocol_advent", "PGRST203"]]);

  // le journal lui-même n'est jamais suivi (pas de boucle)
  await client.rpc("log_client_error", {});
  assert.equal(seen.length, 1);

  // installé deux fois (rechargement à chaud) : un seul signalement
  watchRpcErrors(client, (fn) => seen.push([fn, "bis"]));
  await client.rpc("get_protocol_advent");
  assert.deepEqual(seen.at(-1), ["get_protocol_advent", "PGRST203"]);
});

test("watchRpcErrors : un refus du jeu n'est pas signalé", async () => {
  const client = fakeClient({ data: null, error: { message: "Not yet", code: "P0001" } });
  const seen = [];
  watchRpcErrors(client, (fn) => seen.push(fn));
  await client.rpc("set_protocol_advent", { p_day: 9 });
  assert.equal(seen.length, 0);
});
