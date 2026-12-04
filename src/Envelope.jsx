import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { getGameSession } from "./gameSession.js";

/* L'enveloppe.
   Vers 60 % de la partie, chacun écrit en secret une phrase pour
   la fin de soirée, ou passe. Elle est scellée côté serveur et ne
   s'ouvre qu'à la fin normale de la partie (EnvelopeReveal).
   Un seul téléphone : chacun écrit à son tour, derrière un écran
   « passe le téléphone ». */

const MAX_LENGTH = 140;

// même règle que le serveur (protocol_envelope_turn)
const envelopeTurn = (targetTurns) =>
  Math.floor((targetTurns || 20) * 0.6) + 1;

/* L'objet enveloppe : dos, lettre, poche avant, rabat et sceau de cire.
   state : "closed" (fermée, sceau entier), "opening" (le sceau se brise,
   le rabat s'ouvre, la lettre monte) ou "sealing" (la lettre descend,
   le rabat se ferme, le sceau tombe dessus). */
function EnvelopeArt({ state = "closed", to, from }) {
  return (
    <span className={`envelope-art is-${state}`} aria-hidden="true">
      <span className="envelope-art-back" />
      <span className="envelope-art-paper" />
      <span className="envelope-art-front" />
      <span className="envelope-art-flap" />
      <span className="envelope-wax">
        <i className="envelope-wax-left" />
        <i className="envelope-wax-right" />
      </span>
      {(to || from) && (
        <span className="envelope-art-address">
          {to && <em>{to}</em>}
          {from && <small>{from}</small>}
        </span>
      )}
    </span>
  );
}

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
        <p className="kicker">L’ENVELOPPE</p>

        {sealing ? (
          <>
            <h2>Scellée jusqu’à la fin.</h2>
            <EnvelopeArt state="sealing" to={`Pour ${names[other]}`} />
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
              <span>Ouvrir mon enveloppe</span>
              <span aria-hidden="true">→</span>
            </button>
          </>
        ) : (
          <>
            <h2>Ce que tu veux pour la fin de soirée.</h2>
            <p className="private-reader-note">
              Une phrase, pour {names[other]}. Elle reste scellée
              jusqu’à la dernière carte, puis vous ouvrez les
              enveloppes ensemble.
            </p>

            <label className="envelope-field">
              <textarea
                aria-label="Ton enveloppe"
                value={message}
                maxLength={MAX_LENGTH}
                rows={3}
                placeholder="J’ai envie que…"
                onChange={(event) => setMessage(event.target.value)}
              />
              <span className="envelope-count" aria-hidden="true">
                {message.length} / {MAX_LENGTH}
              </span>
            </label>

            {error && <p className="envelope-error">{error}</p>}

            <button
              type="button"
              className="primary"
              disabled={busy || !message.trim()}
              onClick={() => seal(message)}
            >
              <span>{busy ? "Un instant…" : "Sceller l’enveloppe"}</span>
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

/* Fin de partie : ouverture des enveloppes, l'une après l'autre,
   avant l'écran de fin. Rien si personne n'a écrit. */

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
  // sceau de cire en train de se briser (index de l'enveloppe)
  const [breaking, setBreaking] = useState(null);
  // l'enveloppe suivante, ramenée à l'écran une fois la lettre posée
  const nextRef = useRef(null);

  useEffect(() => {
    if (opened === 0) {
      return undefined;
    }

    const timer = window.setTimeout(() => {
      nextRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }, 900);

    return () => window.clearTimeout(timer);
  }, [opened]);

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

  const allOpen = opened >= envelopes.length;
  const { playerNumber, singleDevice } = getGameSession(code);
  const mine = (envelope) => !singleDevice && envelope.player_no === playerNumber;

  const current = envelopes[opened];
  const letterFrom = (envelope) =>
    mine(envelope) ? "Ce que tu as écrit" : <>De <em>{envelope.name}</em>, pour toi</>;

  return createPortal(
    <div className="private-reader envelope-reveal">
      <section
        className="private-reader-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Les enveloppes"
      >
        <p className="kicker">LES ENVELOPPES</p>
        <h2>
          {allOpen
            ? envelopes.length === 1
              ? "Ce qui était écrit."
              : "Ce que vous vous êtes écrit."
            : envelopes.length === 1
              ? "Une seule enveloppe ce soir."
              : "Deux enveloppes vous attendent."}
        </h2>

        {/* les lettres déjà ouvertes, posées l'une sous l'autre */}
        {envelopes.slice(0, opened).map((envelope, index) => (
          <article
            key={envelope.player_no}
            className={index % 2 ? "envelope-letter is-tilted" : "envelope-letter"}
          >
            <span className="envelope-letter-from">{letterFrom(envelope)}</span>
            <blockquote>{envelope.message}</blockquote>
            {!mine(envelope) && (
              <span className="envelope-letter-sign">{envelope.name}</span>
            )}
          </article>
        ))}

        {/* l'enveloppe suivante : on touche le sceau */}
        {current && (
          <button
            key={current.player_no}
            ref={nextRef}
            type="button"
            className="envelope-open"
            disabled={breaking !== null}
            aria-label={
              mine(current) ? "Ouvrir ton enveloppe" : `Ouvrir l’enveloppe de ${current.name}`
            }
            onClick={() => {
              setBreaking(opened);
              window.setTimeout(() => {
                setOpened(opened + 1);
                setBreaking(null);
              }, 1400);
            }}
          >
            <EnvelopeArt
              state={breaking === opened ? "opening" : "closed"}
              to={mine(current) ? "Ta lettre" : "Pour toi"}
              from={mine(current) ? "de toi" : `de ${current.name}`}
            />
            <span className="envelope-tap">
              {envelopes.length > 1 && `${opened + 1} / ${envelopes.length} · `}
              Touche le sceau
            </span>
          </button>
        )}

        {allOpen && (
          <button ref={nextRef} type="button" className="primary" onClick={close}>
            <span>Fin de partie</span>
            <span aria-hidden="true">→</span>
          </button>
        )}
      </section>
    </div>,
    document.body
  );
}
