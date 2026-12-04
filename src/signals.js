/* Signes envoyés à l'autre (défi, secret, « ce soir ») par la
   fonction edge send-invitation. Renvoie la phrase à afficher. */
export async function sendSignal(supabase, signal = "tonight") {
  try {
    const { data, error } = await supabase.functions.invoke(
      "send-invitation",
      { body: { signal } }
    );

    if (error) {
      throw error;
    }

    if (!data?.success) {
      throw new Error(data?.error || "Impossible d’envoyer le signal.");
    }

    const messages = {
      secret: "Secret proposé.",
      challenge: "Défi proposé.",
      tonight: "Invitation envoyée.",
    };

    return { ok: true, message: messages[signal] || "Signal envoyé." };
  } catch (err) {
    console.error("SEND INVITATION ERROR:", err);

    // message lisible : l'erreur technique reste dans la console.
    // Cas fréquent : l'autre n'a pas activé les notifications,
    // le signe ne peut alors pas lui parvenir.
    let reason = err?.message || "";

    try {
      const body = await err?.context?.json?.();
      reason = body?.error || reason;
    } catch {
      // corps illisible : on garde le message générique
    }

    return {
      ok: false,
      message: /aucun appareil actif/i.test(reason)
        ? "Ton partenaire n’a pas activé les notifications : le signe ne peut pas lui parvenir pour l’instant."
        : "Le signal n’a pas pu partir. Réessaie dans un instant.",
    };
  }
}
