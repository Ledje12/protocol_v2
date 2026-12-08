import { useEffect, useRef, useState } from "react";

/* Le miroir de la salle de bain : une arche au cadre doré, la lueur
   chaude d'une lampe, et des mots tracés au rouge à lèvres. Sert au
   mot de fin de soirée (Envelope.jsx) : on l'écrit sur le miroir, la
   buée le recouvre, et on l'essuie du doigt à la fin de la partie. */

export function Mirror({ children, className = "" }) {
  return (
    <div className={`mirror ${className}`.trim()}>
      <div className="mirror-glass">{children}</div>
    </div>
  );
}

/* Les mots au rouge à lèvres, avec la signature en dessous. */
export function MirrorWords({ text, signature }) {
  return (
    <p className="mirror-words">
      {text}
      {signature && <span className="mirror-sign">{signature}</span>}
    </p>
  );
}

/* La buée, sur une toile : on l'essuie du doigt. Au-delà de
   WIPE_DONE essuyé, le reste s'évapore tout seul. */
const WIPE_DONE = 0.45;
const BRUSH = 30;

export function MirrorFog({ onClear }) {
  const canvasRef = useRef(null);
  const lastRef = useRef(null);
  const movesRef = useRef(0);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const box = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;

    canvas.width = Math.round(box.width * ratio);
    canvas.height = Math.round(box.height * ratio);

    const context = canvas.getContext("2d");
    context.scale(ratio, ratio);

    // voile laiteux, plus dense en bas, réchauffé par la lampe en haut
    const veil = context.createLinearGradient(0, 0, 0, box.height);
    veil.addColorStop(0, "rgba(238, 222, 208, 0.74)");
    veil.addColorStop(1, "rgba(216, 198, 190, 0.88)");
    context.fillStyle = veil;
    context.fillRect(0, 0, box.width, box.height);

    const glow = context.createRadialGradient(
      box.width * 0.78, box.height * 0.12, 0,
      box.width * 0.78, box.height * 0.12, box.width * 0.6
    );
    glow.addColorStop(0, "rgba(255, 214, 170, 0.45)");
    glow.addColorStop(1, "rgba(255, 214, 170, 0)");
    context.fillStyle = glow;
    context.fillRect(0, 0, box.width, box.height);

    // grain de buée et gouttelettes
    for (let i = 0; i < 900; i += 1) {
      const x = Math.random() * box.width;
      const y = Math.random() * box.height;
      const r = Math.random() * 1.4 + 0.3;
      context.fillStyle = `rgba(255, 255, 255, ${Math.random() * 0.35})`;
      context.beginPath();
      context.arc(x, y, r, 0, Math.PI * 2);
      context.fill();
    }

    for (let i = 0; i < 26; i += 1) {
      const x = Math.random() * box.width;
      const y = Math.random() * box.height * 0.9;
      const r = Math.random() * 2.6 + 1.2;
      context.fillStyle = "rgba(120, 95, 90, 0.18)";
      context.beginPath();
      context.arc(x + 0.6, y + 0.8, r, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "rgba(255, 255, 255, 0.55)";
      context.beginPath();
      context.arc(x, y, r, 0, Math.PI * 2);
      context.fill();
    }
  }, []);

  const clearedShare = () => {
    const canvas = canvasRef.current;
    const { data } = canvas
      .getContext("2d")
      .getImageData(0, 0, canvas.width, canvas.height);
    let clear = 0;
    let total = 0;

    for (let i = 3; i < data.length; i += 4 * 24) {
      total += 1;
      if (data[i] < 40) {
        clear += 1;
      }
    }

    return clear / total;
  };

  // un coup de doigt : des touches rondes, bords doux, le long du geste
  const dab = (context, x, y, brush) => {
    const soft = context.createRadialGradient(x, y, brush * 0.35, x, y, brush);
    soft.addColorStop(0, "rgba(0, 0, 0, 1)");
    soft.addColorStop(1, "rgba(0, 0, 0, 0)");
    context.fillStyle = soft;
    context.beginPath();
    context.arc(x, y, brush, 0, Math.PI * 2);
    context.fill();
  };

  const wipe = (event) => {
    const canvas = canvasRef.current;
    const box = canvas.getBoundingClientRect();
    const point = { x: event.clientX - box.left, y: event.clientY - box.top };
    const from = lastRef.current || point;
    const context = canvas.getContext("2d");

    context.globalCompositeOperation = "destination-out";
    // le doigt couvre la même part du miroir, petit ou grand
    const brush = Math.max(BRUSH, box.width * 0.1);
    const steps = Math.max(1, Math.ceil(Math.hypot(point.x - from.x, point.y - from.y) / 6));

    for (let i = 1; i <= steps; i += 1) {
      dab(
        context,
        from.x + ((point.x - from.x) * i) / steps,
        from.y + ((point.y - from.y) * i) / steps,
        brush
      );
    }

    lastRef.current = point;
    movesRef.current += 1;

    if (movesRef.current % 8 === 0 && !clearing && clearedShare() > WIPE_DONE) {
      setClearing(true);
      window.setTimeout(onClear, 700);
    }
  };

  const clearAll = () => {
    if (!clearing) {
      setClearing(true);
      window.setTimeout(onClear, 700);
    }
  };

  return (
    <canvas
      ref={canvasRef}
      className={clearing ? "mirror-fog is-clearing" : "mirror-fog"}
      role="button"
      tabIndex={0}
      aria-label="Essuyer la buée pour lire le mot"
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          clearAll();
        }
      }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        lastRef.current = null;
        wipe(event);
      }}
      onPointerMove={(event) => {
        if (event.buttons || event.pointerType === "touch") {
          wipe(event);
        }
      }}
      onPointerUp={() => {
        lastRef.current = null;
      }}
    />
  );
}
