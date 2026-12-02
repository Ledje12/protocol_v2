/* =========================================================
   ERREURS D'APPEL AU SERVEUR (RPC)
   Beaucoup d'appels partent « en tâche de fond » et l'écran
   ignore leur échec (ex. : ouvrir une case du calendrier). On
   garde ici une trace des échecs qui signalent un problème de
   base ou d'API (fonction introuvable ou ambiguë, droits, type,
   contrainte…), jamais les refus prévus par le jeu (« Not yet »,
   « Vote in progress »… : code P0001) ni les pertes de réseau.
   ========================================================= */

// refus voulus par les fonctions (raise exception) et session expirée
const EXPECTED = new Set(["P0001", "PGRST301", "PGRST303"]);

export function shouldReportRpcError(error) {
  if (!error || typeof error !== "object") {
    return false;
  }

  const code = String(error.code || "");

  // sans code : coupure réseau, déjà gérée par les écrans
  if (!code || EXPECTED.has(code)) {
    return false;
  }

  return true;
}

/* Branche le suivi sur client.rpc(...) : chaque réponse en erreur
   passe par report(nom de la fonction, erreur), sans rien changer
   à ce que reçoit l'appelant. */
export function watchRpcErrors(client, report) {
  if (!client || client.__rpcWatched) {
    return;
  }

  const original = client.rpc.bind(client);

  client.rpc = (fn, args, options) => {
    const builder = original(fn, args, options);

    if (fn === "log_client_error" || !builder || typeof builder.then !== "function") {
      return builder;
    }

    const then = builder.then.bind(builder);

    builder.then = (onFulfilled, onRejected) =>
      then((result) => {
        try {
          if (shouldReportRpcError(result?.error)) {
            report(fn, result.error);
          }
        } catch {
          // le suivi ne doit jamais gêner l'appel
        }
        return result;
      }).then(onFulfilled, onRejected);

    return builder;
  };

  client.__rpcWatched = true;
}
