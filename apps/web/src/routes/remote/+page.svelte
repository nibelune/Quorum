<script lang="ts">
  import { resolve } from "$app/paths";
  import Countdown from "$lib/Countdown.svelte";
  import { GameConnection } from "$lib/game.svelte";
  import { errorMessage } from "$lib/messages";
  import { byTeam } from "$lib/view";
  import type { ClientMessage, PlayerId } from "@quorum/protocol";
  import { onDestroy } from "svelte";

  // Le jeton vient du QR code du tableau de bord. Il reste dans l'URL : recharger la page suffit à reprendre la main.
  const game = new GameConnection({ token: location.hash.slice(1) });
  onDestroy(() => {
    game.close();
  });

  const view = $derived(game.view?.role === "host" ? game.view : null);
  const players = $derived(view?.players ?? []);
  const teams = $derived(byTeam(players));
  const offline = $derived(game.status !== "open");

  const plural = (count: number, word: string) => `${String(count)} ${word}${count > 1 ? "s" : ""}`;

  function end() {
    if (confirm("Terminer la partie maintenant ?")) game.send({ type: "end" });
  }
</script>

<!-- Le code d'une autre partie, ouvert dans le même onglet, ne change que le fragment. -->
<svelte:window
  onhashchange={() => {
    location.reload();
  }}
/>

<svelte:head><title>Télécommande · Quorum</title></svelte:head>

{#snippet action(label: string, message: ClientMessage, disabled = false)}
  <button
    class="primary action"
    disabled={disabled || offline}
    onclick={() => {
      game.send(message);
    }}>{label}</button
  >
{/snippet}

{#snippet chip(player: { playerId: PlayerId; nickname: string }, captain = false)}
  <li>
    {player.nickname}{#if captain}&nbsp;(capitaine){/if}
    <button
      class="kick"
      aria-label="Exclure {player.nickname}"
      disabled={offline}
      onclick={() => {
        game.send({ type: "kick", playerId: player.playerId });
      }}>✕</button
    >
  </li>
{/snippet}

<main class="on-air">
  {#if !view}
    <p class="notice">
      {#if game.error !== null || game.status === "closed"}
        Ce lien n'est plus valable. Scannez à nouveau le code affiché sur votre tableau de bord.
      {:else}
        Connexion…
      {/if}
    </p>
  {:else}
    {@const stage = view.stage}
    {#if game.status === "reconnecting"}<p class="banner" role="status">Connexion perdue, reconnexion…</p>{/if}

    {#if stage.phase === "lobby"}
      <header>
        <h1>Salle d'attente</h1>
        <p>Code <strong>{view.pin}</strong></p>
      </header>
    {:else if stage.phase === "question" || stage.phase === "reveal"}
      <header>
        <h1>{stage.question.text}</h1>
        {#if stage.phase === "question"}<Countdown deadline={stage.question.deadline} offset={game.clockOffset} />{/if}
      </header>
      {#if stage.phase === "question"}
        <p>{stage.answerCount ?? 0} / {teams.length} {view.mode === "teams" ? "équipes ont répondu" : "réponses"}</p>
      {:else if stage.words && stage.words.length > 0}
        <p>Touchez un mot pour le retirer de l'écran public.</p>
        <ul class="chips">
          {#each stage.words as { text, count } (text)}
            <li>
              <button
                aria-label="Masquer « {text} »"
                disabled={offline}
                onclick={() => {
                  game.send({ type: "hide_word", text });
                }}>{text} · {count}</button
              >
            </li>
          {/each}
        </ul>
      {:else}
        <p>Les réponses sont affichées sur l'écran public.</p>
      {/if}
    {:else if stage.phase === "leaderboard"}
      <h1>Classement</h1>
      <p>Il est affiché sur l'écran public.</p>
    {:else}
      <h1>Partie terminée</h1>
      <p>Le podium est affiché sur l'écran public. Retrouvez les statistiques dans « Mes parties ».</p>
      <a href={resolve("/dashboard")}>Retour au tableau de bord</a>
    {/if}

    {#if stage.phase !== "ended"}
      <!-- Pendant la partie, un joueur dont le téléphone s'est éteint peut être exclu : en équipes, son successeur répond. -->
      <section class="players">
        <h2>{view.mode === "teams" ? `${plural(teams.length, "équipe")} · ` : ""}{plural(players.length, "joueur")}</h2>
        {#if view.mode === "teams"}
          {#each teams as { team, members } (team.teamId)}
            <section aria-label={team.name}>
              <h3>{team.name}</h3>
              <ul class="chips">
                {#each members as player, index (player.playerId)}
                  {@render chip(player, index === 0)}
                {/each}
              </ul>
            </section>
          {/each}
        {:else}
          <ul class="chips">
            {#each players as player (player.playerId)}
              {@render chip(player)}
            {/each}
          </ul>
        {/if}
        <button class="danger end" disabled={offline} onclick={end}>Terminer la partie</button>
      </section>

      <!-- L'étape suivante, toujours sous le pouce. -->
      <footer>
        {#if game.error}<p class="error" role="alert">{errorMessage(game.error)}</p>{/if}
        {#if stage.phase === "lobby"}
          {@render action("Lancer la partie", { type: "start" }, players.length === 0)}
        {:else if stage.phase === "question"}
          {@render action("Arrêter la question", { type: "next", from: "question" })}
        {:else if stage.phase === "reveal"}
          {@render action("Classement", { type: "next", from: "reveal" })}
        {:else}
          {@render action("Suivant", { type: "next", from: "leaderboard" })}
        {/if}
      </footer>
    {/if}
  {/if}
</main>

<style>
  main {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    width: min(32rem, 100%);
    min-height: 100dvh;
    margin: 0 auto;
    padding: 1.25rem 1.25rem 0;
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }

  h1,
  p {
    margin: 0;
    overflow-wrap: anywhere;
  }

  h1 {
    font-size: 1.5rem;
    font-stretch: 100%;
  }

  h2 {
    margin: 0 0 0.75rem;
    font-size: 1.1rem;
  }

  h3 {
    margin: 0.75rem 0 0.5rem;
    font-size: 1rem;
  }

  .notice {
    margin: auto;
    text-align: center;
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .players {
    border-top: 1px solid var(--line);
    padding-top: 1rem;
  }

  .players li {
    display: flex;
    align-items: center;
    border-radius: 999px;
    padding-left: 1rem;
    background: var(--surface);
  }

  /* 44 px au moins : une cible facile à toucher. */
  .kick {
    min-width: 2.75rem;
    min-height: 2.75rem;
    border: none;
    padding: 0;
    background: transparent;
  }

  .end {
    margin-top: 1.5rem;
  }

  footer {
    position: sticky;
    bottom: 0;
    display: grid;
    gap: 0.5rem;
    margin-top: auto;
    padding: 0.75rem 0 max(1.25rem, env(safe-area-inset-bottom));
    background: var(--background);
  }

  .action {
    padding: 1.2rem;
    font-size: 1.3rem;
  }
</style>
