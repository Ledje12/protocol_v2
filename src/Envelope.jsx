import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { getGameSession } from "./gameSession.js";
import { Mirror, MirrorFog, MirrorWords } from "./Mirror.jsx";

/* L'enveloppe (à l'écran : le mot sur le miroir).
   Vers 60 % de la partie, chacun écrit en secret une phrase pour
   la fin de soirée, au rouge à lèvres sur un miroir, ou passe. La
   buée la recouvre ; à la fin, on l'essuie du doigt. Elle est scellée côté serveur et ne
   s'ouvre qu'à la fin normale de la partie (EnvelopeReveal).
   Un seul téléphone : chacun écrit à son tour, derrière un écran
   « passe le téléphone ». */

const MAX_LENGTH = 140;

// même règle que le serveur (protocol_envelope_turn)
const envelopeTurn = (targetTurns) =>
  Math.floor((targetTurns || 20) * 0.6) + 1;

export function EnvelopeWriter({ supabase, code, game, singleDevice, names }) {
  // joueurs qui doivent encore écrire, dans l'ordre
  const [pending, setPending] = useState([]);

  // un seul téléphone : écran de passage avant d'écrire
  const [ready, setReady] = useState(!singleDevice);

  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // la lettre glisse dans l'enveloppe, qui se ferme sous le sceau
  const [sealing, setSealing] = useState(false);

  const due =
    game?.status === "playing" &&
    game.turn_no >= envelopeTurn(game.target_turns);

  useEffect(() => {
    let active = true;

    if (!due) {
      return undefined;
    }

    const players = singleDevice
      ? [game.active_player || 1, game.active_player === 1 ? 2 : 1]
      : [null];

    Promise.all(
      players.map((player) =>
        player
          ? supabase.rpc("get_protocol_envelope_as", {
              p_game_code: code,
              p_player_no: player,
            })
          : supabase.rpc("get_protocol_envelope", { p_game_code: code })
      )
    ).then((results) => {
      if (!active || results.some((result) => result.error)) {
        return;
      }

      setPending(
        results
          .map((result) => result.data)
          .filter((state) => state?.due && !state.sealed)
          .map((state) => state.player_no)
      );
    });

    return () => {
      active = false;
    };
    // on revérifie à chaque tour ; active_player ne sert qu'à l'ordre
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, code, due, game?.turn_no, singleDevice]);

  const current = pending[0];

  if (!due || !current) {
    return null;
  }

  const other = current === 1 ? 2 : 1;

  const seal = async (text) => {
    setBusy(true);
    setError("");

    const { error: rpcError } = singleDevice
      ? await supabase.rpc("seal_protocol_envelope_as", {
          p_game_code: code,
          p_player_no: current,
          p_message: text,
        })
      : await supabase.rpc("seal_protocol_envelope", {
          p_game_code: code,
          p_message: text,
        });

    setBusy(false);

    // déjà scellée (autre onglet, double appui) : on passe à la suite
    if (rpcError && !/already sealed/i.test(rpcError.message)) {
      console.error("ENVELOPE SEAL ERROR:", rpcError);
      setError("L’enveloppe n’a pas pu être scellée. Réessaie.");
      return;
    }

    if (text) {
      setSealing(true);
      await new Promise((resolve) => window.setTimeout(resolve, 1700));
      setSealing(false);
    }

    setMessage("");
    setReady(!singleDevice);
    setPending((list) => list.slice(1));
  };

  return createPortal(
    <div className="private-reader envelope-writer">
      <section
        className="private-reader-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="L’enveloppe"
      >
        <p className="kicker">LE MIROIR</p>

        {sealing ? (
          <>
            <h2>La buée le garde jusqu’à la fin.</h2>
            <Mirror className="is-misting">
              <MirrorWords text={message} />
            </Mirror>
          </>
        ) : !ready ? (
          <>
            <h2>
              <em>{names[current]}</em>, prends le téléphone.
            </h2>
            <p className="private-reader-note">
              {names[other]}, ne regarde pas : ce qui suit n’est que
              pour {names[current]}.
            </p>
            <button type="button" className="primary" onClick={() => setReady(true)}>
              <span>Écrire mon mot</span>
              <span aria-hidden="true">→</span>
            </button>
          </>
        ) : (
          <>
            <h2>
              Un mot pour <em>{names[other]}</em>, sur le miroir.
            </h2>
            <p className="private-reader-note">
              Ce que tu veux pour la fin de soirée. La buée le cache
              jusqu’à la dernière carte, puis vous l’essuyez ensemble.
            </p>

            <Mirror className="is-writing">
              <textarea
                className="mirror-input"
                aria-label={`Ton mot pour ${names[other]}`}
                value={message}
                maxLength={MAX_LENGTH}
                rows={4}
                placeholder="J’ai envie que…"
                onChange={(event) => setMessage(event.target.value)}
              />
            </Mirror>
            <span className="mirror-count" aria-hidden="true">
              {message.length} / {MAX_LENGTH}
            </span>

            {error && <p className="envelope-error">{error}</p>}

            <button
              type="button"
              className="primary"
              disabled={busy || !message.trim()}
              onClick={() => seal(message)}
            >
              <span>{busy ? "Un instant…" : "Laisser le mot"}</span>
              <span aria-hidden="true">✦</span>
            </button>

            <button
              type="button"
              className="envelope-skip"
              disabled={busy}
              onClick={() => seal("")}
            >
              Passer, sans rien écrire
            </button>

            <p className="envelope-hint">
              {names[other]} ne saura pas si tu as écrit ou passé.
            </p>
          </>
        )}
      </section>
    </div>,
    document.body
  );
}

/* Fin de partie : les mots sur le miroir, l'un après l'autre, à
   essuyer du doigt, avant l'écran de fin. Rien si personne n'a écrit. */

const seenKey = (game) =>
  `protocol-envelopes-seen-${game.id}-${game.finished_at || ""}`;

const wasSeen = (game) => {
  try {
    return localStorage.getItem(seenKey(game)) === "1";
  } catch {
    return false;
  }
};

export function EnvelopeReveal({ supabase, code, game }) {
  const [envelopes, setEnvelopes] = useState(null);
  const [opened, setOpened] = useState(0);
  const [closed, setClosed] = useState(() => wasSeen(game));
  // la buée du miroir en cours est essuyée
  const [cleared, setCleared] = useState(false);

  useEffect(() => {
    let active = true;

    if (closed) {
      return undefined;
    }

    supabase
      .rpc("open_protocol_envelopes", { p_game_code: code })
      .then(({ data, error }) => {
        if (active) {
          const list = !error && Array.isArray(data) ? data : [];
          const { playerNumber, singleDevice } = getGameSession(code);

          // chacun ouvre d'abord celle qui lui est adressée
          setEnvelopes(
            singleDevice
              ? list
              : [...list].sort(
                  (a, b) =>
                    (a.player_no === playerNumber) - (b.player_no === playerNumber)
                )
          );
        }
      });

    return () => {
      active = false;
    };
  }, [supabase, code, closed]);

  if (closed || !envelopes || envelopes.length === 0) {
    return null;
  }

  const close = () => {
    try {
      localStorage.setItem(seenKey(game), "1");
    } catch {
      // stockage indisponible : l'écran se fermera quand même
    }

    setClosed(true);
  };

  const { playerNumber, singleDevice } = getGameSession(code);
  const mine = (envelope) => !singleDevice && envelope.player_no === playerNumber;

  const current = envelopes[opened];
  const isLast = opened >= envelopes.length - 1;
  const recipient = (envelope) =>
    envelope.player_no === 1 ? game.player_2_name : game.player_1_name;

  const next = () => {
    if (isLast) {
      close();
      return;
    }

    setOpened(opened + 1);
    setCleared(false);
  };

  return createPortal(
    <div className="private-reader envelope-reveal">
      <section
        className="private-reader-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Les mots sur le miroir"
      >
        <p className="kicker">
          LE MIROIR
          {envelopes.length > 1 && ` · ${opened + 1} / ${envelopes.length}`}
        </p>
        <h2>
          {mine(current) ? (
            <>Ton mot, pour <em>{recipient(current)}</em>.</>
          ) : singleDevice ? (
            <>Le mot de <em>{current.name}</em>.</>
          ) : (
            <><em>{current.name}</em> t’a laissé un mot.</>
          )}
        </h2>

        <Mirror key={current.player_no}>
          <MirrorWords text={current.message} signature={current.name} />
          {!cleared && <MirrorFog onClear={() => setCleared(true)} />}
        </Mirror>

        {cleared ? (
          <button type="button" className="primary mirror-next" onClick={next}>
            <span>{isLast ? "Fin de partie" : "Le mot suivant"}</span>
            <span aria-hidden="true">→</span>
          </button>
        ) : (
          <p className="mirror-hint">Essuie la buée du doigt.</p>
        )}
      </section>
    </div>,
    document.body
  );
}
