import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import "./vote.css";
import { fillNames } from "./personalise.js";
import { playSound } from "./sounds.js";

/* Carte « Oui / Non », en carte du soir : cinq envies imprimées comme
   un menu. Chacun, en secret sur son téléphone, raye du doigt celles
   qu'il ne veut pas ; le reste vaut oui. Une seule envie commune est
   tirée et arrivera dans les tours qui viennent. Les réponses partent
   au serveur à la validation (définitives) ; l'autre ne voit que
   l'avancée. */

// part du trait à tracer pour que la ligne soit rayée
const STRIKE_DONE = 0.5;

// un résultat « vu » par vote (deux votes par partie)
const seenKey = (gameId, round) => `protocol_vote_seen_${gameId}_${round || 1}`;

const wasSeen = (gameId, round) => {
  try {
    return localStorage.getItem(seenKey(gameId, round)) === "1";
  } catch {
    return false;
  }
};

const TYPE_NAMES = { action: "Action", scene: "Scène", truth: "Vérité", duel: "Duel" };

/* Un trait de crayon un peu tremblé, propre à chaque ligne. */
const strokePath = (seed) => {
  const points = [];
  for (let i = 0; i <= 10; i += 1) {
    const x = i * 10;
    const y = 6 + Math.sin(i * 1.9 + seed * 2.3) * 1.3 + (i / 10 - 0.5) * (seed % 2 ? 1.6 : -1.6);
    points.push(`${x.toFixed(1)} ${y.toFixed(2)}`);
  }
  return `M${points.join(" L")}`;
};

function Stroke({ seed, progress, drawing }) {
  return (
    <svg className="menu-stroke" viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true">
      <path
        d={strokePath(seed)}
        pathLength="1"
        style={{
          strokeDashoffset: 1 - progress,
          transition: drawing ? "none" : "stroke-dashoffset 0.28s ease",
        }}
      />
    </svg>
  );
}

/* Une ligne du menu : on la raye en glissant le doigt de gauche à
   droite ; une ligne rayée se rétablit d'une touche. */
function MenuLine({ card, struck, locked, meta, prompt, onStrike }) {
  const startRef = useRef(null);
  const [drag, setDrag] = useState(null);

  const progress = drag !== null ? drag : struck ? 1 : 0;

  const onDown = (event) => {
    if (locked) return;
    startRef.current = { x: event.clientX, y: event.clientY, width: event.currentTarget.offsetWidth };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onMove = (event) => {
    const start = startRef.current;
    if (!start || struck) return;
    const dx = event.clientX - start.x;
    if (drag === null && Math.abs(dx) < 8) return;
    setDrag(Math.max(0, Math.min(1, dx / (start.width * 0.8))));
  };

  const onUp = (event) => {
    const start = startRef.current;
    startRef.current = null;
    if (!start) return;
    const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);

    if (struck) {
      if (moved < 10) onStrike(false);
    } else if (drag !== null && drag >= STRIKE_DONE) {
      onStrike(true);
      navigator.vibrate?.(8);
    }
    setDrag(null);
  };

  const onCancel = () => {
    startRef.current = null;
    setDrag(null);
  };

  const classes = ["menu-item"];
  if (struck) classes.push("is-struck");
  if (locked) classes.push("is-locked");

  return (
    <li
      className={classes.join(" ")}
      data-type={card.type}
      role="checkbox"
      aria-checked={!struck}
      aria-disabled={locked || undefined}
      aria-label={`${card.title} : ${struck ? "non" : "oui"}`}
      tabIndex={locked ? -1 : 0}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onCancel}
      onKeyDown={(event) => {
        if (!locked && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          onStrike(!struck);
        }
      }}
    >
      {meta}
      <h3 className="menu-title">
        <span>
          {card.title}
          <Stroke seed={card.position || 1} progress={progress} drawing={drag !== null} />
        </span>
      </h3>
      <p className="menu-desc">{locked ? "Déjà choisie." : prompt}</p>
    </li>
  );
}

/* Les envies effacées : des lignes sans texte, rayées, qui s'en vont. */
function Ghosts({ count }) {
  return Array.from({ length: count }, (_, i) => (
    <li key={i} className="menu-ghost" style={{ "--i": i }} aria-hidden="true">
      <i />
      <Stroke seed={i + 2} progress={1} drawing />
    </li>
  ));
}

export default function VoteCard({
  supabase,
  code,
  gameId,
  vote,
  playerNumber,
  names,
  sexes,
  onChanged,
  // un seul téléphone : chacun vote à son tour, en se le passant
  singleDevice = false,
  activePlayer = 1,
}) {
  const [started, setStarted] = useState(false);
  const [decided, setDecided] = useState({});
  // lignes rayées, avant validation : `${joueur}-${position}`
  const [struck, setStruck] = useState({});
  // un seul téléphone : le joueur qui tient le téléphone a confirmé
  const [holder, setHolder] = useState(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [seen, setSeen] = useState(() => wasSeen(gameId, vote?.round));
  const soundPlayed = useRef(false);
  const overlayRef = useRef(null);
  // chaque écran commence en haut (l'annonce défile sur petit écran)
  const toTop = () => overlayRef.current?.scrollTo?.(0, 0);

  const isDone = vote?.status === "done";

  useEffect(() => {
    if (isDone && !seen && vote.result === "match" && !soundPlayed.current) {
      soundPlayed.current = true;
      playSound("win");
    }
  }, [isDone, seen, vote?.result]);

  if (!vote || (isDone && seen)) {
    return null;
  }

  const total = (vote.cards || []).length;
  const countOf = (player) =>
    (vote.cards || []).filter(
      (card) => card[`voted_p${player}`] || decided[`${player}-${card.position}`] !== undefined
    ).length;

  // qui vote maintenant : sur un seul téléphone, celui qui a la main
  // d'abord, puis l'autre ; sinon le propriétaire du téléphone
  const voter = singleDevice
    ? [activePlayer, 3 - activePlayer].find((player) => countOf(player) < total) || activePlayer
    : playerNumber;
  const viewer = singleDevice ? voter : playerNumber;

  const other = 3 - viewer;
  const partnerName = names[other] || "l’autre";

  const render = (text, forPlayer) =>
    fillNames(
      text,
      {
        active: names[forPlayer],
        partner: names[3 - forPlayer],
        me: names[viewer],
        other: names[other],
      },
      {
        active: sexes[forPlayer],
        partner: sexes[3 - forPlayer],
        me: sexes[viewer],
        other: sexes[other],
      }
    );

  const meta = (card) => (
    <p className="menu-meta">
      <em>{TYPE_NAMES[card.type] || ""}</em>
      <span>
        {!singleDevice && card.for_player === viewer ? "pour toi" : `pour ${names[card.for_player] || ""}`}
      </span>
      {card.intensity ? <span>niveau {card.intensity}</span> : null}
    </p>
  );

  const close = () => {
    try {
      localStorage.setItem(seenKey(gameId, vote.round), "1");
    } catch {
      // sans stockage : le résultat s'efface au tour suivant
    }
    setSeen(true);
  };

  const menuHead = (title, sub) => (
    <header className="menu-head">
      <h2>{title}</h2>
      <em>{sub}</em>
    </header>
  );

  let screen;

  if (isDone) {
    const match = vote.result === "match" ? vote.card : null;
    screen = match ? (
      <section className="vote-screen" key="match">
        <div className="menu is-reveal">
          {menuHead("Ce soir", "une envie commune")}
          <ol className="menu-list">
            <Ghosts count={Math.max(0, (total || 5) - 1)} />
            <li className="menu-item is-chosen" data-type={match.type}>
              <span className="menu-ribbon">Vous l’avez choisie tous les deux</span>
              {meta(match)}
              <h3 className="menu-title">
                <span>{match.title}</span>
              </h3>
              <p className="menu-desc">{render(match.prompt, match.for_player)}</p>
            </li>
          </ol>
        </div>
        <p className="vote-note">
          C’est la prochaine carte, pour{" "}
          {!singleDevice && match.for_player === viewer ? "toi" : names[match.for_player]}.
          Les autres, personne ne saura qui les a rayées.
        </p>
        <button type="button" className="vote-cta" onClick={close}>
          <span>On continue</span>
          <span aria-hidden="true">→</span>
        </button>
      </section>
    ) : (
      <section className="vote-screen vote-centered" key="none">
        <div className="menu is-reveal is-empty">
          {menuHead("Ce soir", "rien à la carte")}
          <ol className="menu-list">
            <Ghosts count={total || 5} />
          </ol>
        </div>
        <h2>Pas cette fois.</h2>
        <p className="vote-copy">
          Aucune des cinq n’a fait l’unanimité.
          <br />
          Personne ne saura lesquelles.
        </p>
        <button type="button" className="vote-ghost" onClick={close}>
          La partie continue
        </button>
      </section>
    );
  } else {
    const myCards = (vote.cards || []).map((card) => ({
      card,
      sent:
        (singleDevice ? card[`voted_p${voter}`] : card.voted) ||
        decided[`${voter}-${card.position}`] !== undefined,
    }));
    const mineDone = myCards.every(({ sent }) => sent);
    const nobodyStarted = countOf(1) === 0 && countOf(2) === 0;

    if (!started && (singleDevice ? nobodyStarted : vote.mine === 0 && Object.keys(decided).length === 0)) {
      screen = (
        <section className="vote-screen" key="intro">
          <p className="vote-kicker">
            {vote.round === 2 ? "Oui / non · deuxième vote" : "Oui / non"}
          </p>
          <h2>
            {total === 5 ? "Cinq" : total} envies.
            <br />
            <em>Deux avis.</em>
          </h2>
          <div className="menu-cover" aria-hidden="true">
            <span className="menu-brand">PROTOCOL</span>
            <b>La carte</b>
            <em>du soir</em>
          </div>
          <p className="vote-copy">
            {singleDevice
              ? "Chacun son tour, en secret : le téléphone passe de main en main. Raye du doigt ce que tu ne veux pas ; le reste, c’est oui."
              : "Chacun sur son téléphone. Raye du doigt ce que tu ne veux pas ; le reste, c’est oui."}
          </p>
          <p className="vote-note">
            Si vous gardez la même, l’une d’elles sera tirée au hasard et
            sera la prochaine carte. Personne ne saura ce que l’autre a rayé.
          </p>
          <button type="button" className="vote-cta" onClick={() => { setStarted(true); toTop(); }}>
            <span>Ouvrir la carte</span>
            <span aria-hidden="true">→</span>
          </button>
        </section>
      );
    } else if (singleDevice && holder !== voter) {
      // un seul téléphone : on le passe, l'autre ne regarde pas
      screen = (
        <section className="vote-screen vote-centered" key={`pass-${voter}`}>
          <div className="vote-seal" aria-hidden="true">P</div>
          <h2>
            <em>{names[voter]}</em>,
            <br />
            prends le téléphone.
          </h2>
          <p className="vote-copy">
            {names[3 - voter]}, ne regarde pas : ce qui suit n’est que pour{" "}
            {names[voter]}.
          </p>
          <button type="button" className="vote-cta" onClick={() => { setHolder(voter); toTop(); }}>
            <span>Ouvrir ma carte</span>
            <span aria-hidden="true">→</span>
          </button>
        </section>
      );
    } else if (mineDone) {
      screen = (
        <section className="vote-screen vote-centered" key="wait">
          <div className="vote-seal" aria-hidden="true">P</div>
          <h2>
            Tes choix
            <br />
            <em>sont scellés.</em>
          </h2>
          <p className="vote-copy">Même toi, tu ne les reverras pas.</p>
          <span className="vote-partner">
            <span className="vote-dot" aria-hidden="true" />
            {partnerName} lit encore la carte… {Math.min(vote.partner, total)} / {total}
          </span>
        </section>
      );
    } else {
      const keyOf = (card) => `${voter}-${card.position}`;
      const struckCount = myCards.filter(({ card, sent }) => !sent && struck[keyOf(card)]).length;

      const validate = async () => {
        if (sending) return;
        setSending(true);
        setError("");

        for (const { card, sent } of myCards) {
          if (sent) continue;
          const yes = !struck[keyOf(card)];
          const { error: rpcError } = singleDevice
            ? await supabase.rpc("cast_protocol_vote_as", {
                p_game_code: code,
                p_player_no: voter,
                p_position: card.position,
                p_yes: yes,
              })
            : await supabase.rpc("cast_protocol_vote", {
                p_game_code: code,
                p_position: card.position,
                p_yes: yes,
              });

          if (rpcError && !/already cast/i.test(rpcError.message || "")) {
            setError("Tes choix ne sont pas tous partis. Réessaie.");
            setSending(false);
            onChanged?.();
            return;
          }

          setDecided((current) => ({ ...current, [keyOf(card)]: yes }));
        }

        setSending(false);
        toTop();
        onChanged?.();
      };

      screen = (
        <section className="vote-screen" key="menu">
          <div className="menu">
            {menuHead("La carte", vote.round === 2 ? "deuxième service" : "du soir")}
            <ol className="menu-list">
              {myCards.map(({ card, sent }) => (
                <MenuLine
                  key={card.position}
                  card={card}
                  locked={sent || sending}
                  struck={!sent && Boolean(struck[keyOf(card)])}
                  meta={meta(card)}
                  prompt={render(card.prompt, card.for_player)}
                  onStrike={(value) => setStruck((current) => ({ ...current, [keyOf(card)]: value }))}
                />
              ))}
            </ol>
          </div>

          <p className="vote-hint">
            Raye du doigt ce que tu ne veux pas. Une touche efface le trait.
          </p>
          {error && <p className="vote-error">{error}</p>}

          <button type="button" className="vote-cta" disabled={sending} onClick={validate}>
            <span>
              {sending
                ? "Envoi…"
                : struckCount === 0
                  ? "Je garde tout"
                  : `Je valide · ${struckCount} rayée${struckCount > 1 ? "s" : ""}`}
            </span>
            <span aria-hidden="true">→</span>
          </button>
        </section>
      );
    }
  }

  return createPortal(
    <div className="vote-overlay" ref={overlayRef} role="dialog" aria-modal="true" aria-label="Oui / Non">
      <header className="vote-top">
        <span className="vote-brand">PROTOCOL</span>
        <span className="vote-pill">Oui / non</span>
      </header>
      {screen}
    </div>,
    document.body
  );
}
