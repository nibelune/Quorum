<script lang="ts">
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import QrCode from "$lib/QrCode.svelte";
  import { api } from "$lib/api";
  import { publicUrl } from "$lib/origin";
  import { HostToken } from "@quorum/protocol";

  const gameId = page.params.gameId ?? "";
  // Le jeton est dans le fragment : le navigateur ne l'envoie jamais au serveur, il n'apparaît dans aucun log.
  const remotePath = api(HostToken, `/games/${gameId}/remote-token`, { method: "POST" }).then(
    ({ token }) => `${resolve("/remote")}#${token}`,
  );
</script>

<h1>Partie prête</h1>

{#await remotePath}
  <p>Chargement…</p>
{:then path}
  <div class="steps">
    <section>
      <h2>1. Votre télécommande</h2>
      <p>Scannez ce code avec votre téléphone pour animer la partie.</p>
      <QrCode url={publicUrl(path).href} alt="QR code de la télécommande" />
      <p class="warning">Ne projetez pas cette page : ce code donne le contrôle de la partie.</p>
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- chemin déjà résolu, suivi du jeton -->
      <a href={path} target="_blank">Piloter depuis cet ordinateur</a>
    </section>
    <section>
      <h2>2. L'écran public</h2>
      <p>À projeter : le code pour rejoindre la partie, les questions et le classement.</p>
      <a class="button primary" href={resolve("/host/[gameId]", { gameId })} target="_blank">Ouvrir l'écran public</a>
    </section>
  </div>
  <p>Une fois la partie terminée : <a href={resolve("/dashboard/games/[id]", { id: gameId })}>voir les statistiques</a>.</p>
{:catch}
  <p class="error">Cette partie n'existe plus.</p>
{/await}

<style>
  .steps {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(17rem, 1fr));
    gap: 2.5rem;
    margin-bottom: 2.5rem;
  }

  section {
    display: grid;
    gap: 1rem;
    align-content: start;
    justify-items: start;
    border-top: 2px solid var(--ink);
    padding-top: 1.1rem;
  }

  h2,
  section p {
    margin: 0;
  }

  h2 {
    font-size: 1.35rem;
  }

  .warning {
    font-weight: 700;
    color: var(--danger);
  }
</style>
