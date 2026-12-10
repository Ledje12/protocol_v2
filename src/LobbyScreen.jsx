import { useEffect, useState } from "react";
import Footer from "./Footer.jsx";
import { getGameSession } from "./gameSession.js";
import LoadingScreen from "./LoadingScreen.jsx";
import StateScreen from "./StateScreen.jsx";
import { supabase } from "./supabaseClient.js";
import { deName } from "./personalise.js";
import { humanError } from "./networkError.js";

/* =========================================================
   LOBBY
   ========================================================= */

export default function LobbyScreen({
  code,
  navigate,
  // prénom du partenaire du couple : connu avant même qu'il rejoigne
  couplePartnerName = null,
}) {
  const [game, setGame] =
    useState(null);

  const [loading, setLoading] =
    useState(true);

  const [readyLoading, setReadyLoading] =
    useState(false);

  const [error, setError] =
    useState("");

  const {
    playerNumber,
    valid: hasGameSession,
  } = getGameSession(code);

  const goCalibration = () => {
    navigate(
      `/game/${code}/calibration`
    );
  };

  const processGame = (
    updatedGame
  ) => {
    if (!updatedGame) {
      return;
    }

    setGame(updatedGame);

    if (
      updatedGame.status ===
        "calibrating" ||
      updatedGame.status ===
        "calibration_ready"
    ) {
      goCalibration();
      return;
    }

    // partie déjà lancée (téléphone rouvert sur le salon, retour
    // arrière) : on rejoint la carte en cours au lieu d'attendre
    if (
      ["playing", "paused", "finished"].includes(
        updatedGame.status
      )
    ) {
      navigate(`/game/${code}/play`);
    }
  };

  const loadGame = async () => {
    if (!hasGameSession) {
      throw new Error(
        "Session de partie invalide."
      );
    }

    const {
      data,
      error: loadError,
    } = await supabase.rpc(
      "get_protocol_game",
      {
        p_game_code: code,
      }
    );

    if (loadError) {
      throw loadError;
    }

    const gameData =
      Array.isArray(data)
        ? data[0]
        : data;

    if (!gameData) {
      throw new Error(
        "Partie introuvable."
      );
    }

    processGame(gameData);

    return gameData;
  };

  useEffect(() => {
    let active = true;

    const initialise = async () => {
      try {
        const data =
          await loadGame();

        if (
          active &&
          data.status !==
            "calibrating"
        ) {
          setGame(data);
        }
      } catch (err) {
        console.error(err);

        if (active) {
          setError(
            "Partie introuvable."
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    initialise();

    /*
     * Polling = filet de sécurité.
     *
     * Si Realtime rate un événement,
     * on vérifie quand même Supabase.
     */
    const polling =
      window.setInterval(
        async () => {
          if (!active) return;

          try {
            await loadGame();
          } catch (err) {
            console.error(
              "POLL ERROR:",
              err
            );
          }
        },
        1500
      );

    return () => {
      active = false;

      window.clearInterval(
        polling
      );

    };
  }, [code]);

  const setReady = async () => {
    if (
      !game ||
      readyLoading ||
      !hasGameSession
    ) {
      return;
    }

    try {
      setReadyLoading(true);
      setError("");

        const {
          error: readyError,
        } = await supabase.rpc(
          "set_protocol_ready",
          {
            p_game_code: code,
          }
        );

      if (readyError) {
        throw readyError;
      }

      await loadGame();

    } catch (err) {
      console.error(
        "READY ERROR:",
        err
      );

      setError(
        humanError(err, err?.message || "Impossible de continuer.")
      );

    } finally {
      setReadyLoading(false);
    }
  };

  if (loading) {
    return (
      <LoadingScreen />
    );
  }

  if (
    error &&
    !game
  ) {
    return (
      <StateScreen
        title={
          error === "Partie introuvable."
            ? "Partie introuvable."
            : "La partie ne répond pas."
        }
        text={
          error === "Partie introuvable."
            ? "Le code n’est plus valable, ou la partie est terminée."
            : "Impossible de charger la partie. Vérifie ta connexion puis réessaie."
        }
        actionLabel="Retour à l’accueil"
        onAction={() =>
          navigate("/")
        }
      />
    );
  }

  if (!hasGameSession) {
    return (
      <StateScreen
        title="Pas sur ce téléphone."
        text="Ce téléphone n’est pas associé à cette partie. Rejoins-la avec son code."
        actionLabel="Retour à l’accueil"
        onAction={() =>
          navigate("/")
        }
      />
    );
  }

  const myName =
    playerNumber === 1
      ? game.player_1_name
      : game.player_2_name;

  const partnerName =
    (playerNumber === 1
      ? game.player_2_name
      : game.player_1_name) || couplePartnerName;

  const connected =
    game.player_count === 2;

  // « prêt » ou « prête » selon le profil
  const mySex =
    playerNumber === 1
      ? game.player_1_sex
      : game.player_2_sex;
  const e = mySex === "female" ? "e" : "";

  const playerReady =
    playerNumber === 1
      ? game.player_1_ready
      : game.player_2_ready;

  const partnerReady =
    playerNumber === 1
      ? game.player_2_ready
      : game.player_1_ready;

  return (
    <main className="app">
      <div className="glow glow-center" />

      <header className="header">
        <span className="logo">
          PROTOCOL
        </span>

      <span className="pill">
        {myName}
      </span>
      </header>

      <section className={connected ? "lobby is-connected" : "lobby"}>
        <div className="code-card">
          {/* les téléphones sont associés : l'autre voit la partie sur son
              accueil. Le code ne sert plus qu'en secours, en petit. */}
          <p className="kicker">
            {connected ? "VOUS ÊTES DEUX" : "LA PARTIE EST LANCÉE"}
          </p>

          <p className={connected ? "lobby-headline is-done" : "lobby-headline"}>
            {connected
              ? playerNumber === 1
                ? `${partnerName || "Ton partenaire"} a rejoint la partie.`
                : `Tu as rejoint la partie ${deName(partnerName || "ton partenaire")}.`
              : `${partnerName || "L’autre"} la voit sur son accueil.`}
          </p>

          {!connected && (
            <p className="small-text">
              Un toucher sur « Rejoindre » suffit.
            </p>
          )}

          <div
            className={
              connected
                ? "status connected"
                : "status"
            }
          >
            <span className="orb" />

            {connected
              ? "Vous êtes connectés"
              : "En attente de l’autre"}
          </div>

          {!connected && (
            <p className="lobby-fallback-code">
              Si besoin, le code : <strong>{code}</strong>
            </p>
          )}
        </div>

        {!connected && (
          <button
            type="button"
            className="secondary lobby-leave"
            onClick={() => navigate("/")}
          >
            Retour à l’accueil
          </button>
        )}

        {connected && (
          <div className="ready-area">
            <p className="kicker">
              AVANT DE COMMENCER
            </p>

            <h1>
              Prêt{e} à
              <br />
              jouer ?
            </h1>

            <p className="intro">
              La prochaine étape est
              individuelle. Ton choix
              restera privé.
            </p>

            {!playerReady ? (
              <button
                className="primary"
                onClick={setReady}
                disabled={
                  readyLoading
                }
              >
                <span>
                  {readyLoading
                    ? "Un instant…"
                    : `Je suis prêt${e}`}
                </span>

                <span>→</span>
              </button>
            ) : (
              <div className="ready-box">
                <div className="check">
                  ✓
                </div>

                <div>
                  <strong>
                    Tu es prêt{e}.
                  </strong>

                  <span>
                    {partnerReady
                      ? "La partie commence…"
                      : `On attend ${partnerName || "l’autre"}.`}
                  </span>
                </div>
              </div>
            )}

            {error && (
              <p className="error">
                {error}
              </p>
            )}
          </div>
        )}
      </section>

      <Footer />
    </main>
  );
}
