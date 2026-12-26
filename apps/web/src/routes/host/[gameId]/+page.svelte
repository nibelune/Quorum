<script lang="ts">
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import Bulbs from "$lib/Bulbs.svelte";
  import ChoiceShape from "$lib/ChoiceShape.svelte";
  import Countdown from "$lib/Countdown.svelte";
  import QrCode from "$lib/QrCode.svelte";
  import Standings from "$lib/Standings.svelte";
  import { api } from "$lib/api";
  import { GameConnection } from "$lib/game.svelte";
  import { errorMessage } from "$lib/messages";
  import { publicUrl } from "$lib/origin";
  import { HostToken } from "@quorum/protocol";
  import { onDestroy } from "svelte";

  // L'écran public, projeté : il n'affiche que le jeu. Tout se commande depuis la télécommande (/remote, ADR 0016).
  const gameId = page.params.gameId ?? "";
  let game = $state<GameConnection | null>(null);
  let failed = $state(false);
  // L'animateur a pu quitter la page avant la réponse de l'API : aucune connexion n'est alors ouverte.
  let destroyed = false;

  const fetchToken = async () => (await api(HostToken, `/games/${gameId}/host-token`, { method: "POST" })).token;
  fetchToken()
    .then((token) => {
      if (!destroyed) game = new GameConnection({ token, refreshToken: fetchToken });
    })
    .catch(() => {
      failed = true;
    });
  onDestroy(() => {
    destroyed = true;
    game?.close();
  });

  const view = $derived(game?.view?.role === "host" ? game.view : null);
  // Dérivé du seul PIN : le QR code n'est pas régénéré à chaque arrivée de joueur.
  const pin = $derived(view?.pin);
  const joinUrl = $derived(pin ? publicUrl(`/play?pin=${pin}`) : null);
</script>

<main class="on-air">
  {#if failed}
    <p class="notice">Cette partie n'existe plus. <a href={resolve("/dashboard")}>Retour à mes quiz</a></p>
  {:else if game?.status === "closed"}
    <p class="notice">Connexion perdue. <button
        onclick={() => {
          location.reload();
        }}>Recharger</button
      ></p>
  {:else if !view}
    <p class="notice">Connexion…</p>
  {:else}
    {@const stage = view.stage}
    {#if game?.status === "reconnecting"}<p class="banner" role="status">Connexion perdue, reconnexion…</p>{/if}
    <!-- Pendant une question, la rampe appartient au chrono. -->
    {#if stage.phase !== "question"}<Bulbs />{/if}
    {#if stage.phase === "lobby"}
      <section class="join">
        <div>
          <p>Rejoignez sur <strong>{joinUrl?.host}/play</strong> avec le code</p>
          <p class="pin">{view.pin}</p>
        </div>
        {#if joinUrl}<QrCode url={joinUrl.href} alt="QR code pour rejoindre la partie" />{/if}
      </section>
    {:else if stage.phase === "question" || stage.phase === "reveal"}
      <!-- À la révélation d'une remise dans l'ordre, les éléments prennent leur place, numérotés. -->
      {@const correctOrder = stage.phase === "reveal" ? stage.correctOrder : undefined}
      <!-- Les deux tiers du haut : l'énoncé, posé sur l'image de la question. Le tiers du bas : les réponses, en 2 × 2. -->
      <!-- Un nuage de mots n'a pas de choix : le nuage prend toute la place sous l'énoncé. -->
      <section class={["question", { cloud: stage.question.kind === "wordcloud" }]}>
        <div class={["stage", { illustrated: stage.question.imageUrl, long: stage.question.text.length > 110 }]}>
          {#if stage.question.imageUrl}<img src={stage.question.imageUrl} alt="Illustration de la question" />{/if}
          <header>
            <h1>{stage.question.text}</h1>
            {#if stage.phase === "question"}<Countdown deadline={stage.question.deadline} offset={game?.clockOffset ?? 0} bulbs />{/if}
          </header>
        </div>
        {#if stage.question.kind === "wordcloud"}
          {#if stage.phase === "reveal"}
            {@const words = stage.words ?? []}
            {@const most = Math.max(1, ...words.map(({ count }) => count))}
            <ul class="cloud">
              {#each words as { text, count } (text)}
                <li style:font-size="{1.5 + (count / most) * 4.5}rem">{text}</li>
              {/each}
            </ul>
          {:else}
            <p class="writing">Les joueurs écrivent leur réponse…</p>
          {/if}
        {:else}
        <ul class={["choices", { long: stage.question.choices.some((choice) => choice.length > 45) }]}>
          {#each correctOrder ?? stage.question.choices.map((_, index) => index) as index, position (index)}
            <li
              style:--color="var(--choice-{index})"
              class={[
                "lectern",
                {
                  correct: stage.phase === "reveal" && index === stage.correctIndex,
                  // Un sondage n'a pas de bonne réponse : aucun pupitre ne s'éteint.
                  off: stage.phase === "reveal" && stage.correctIndex !== undefined && index !== stage.correctIndex,
                },
              ]}
            >
              {#if correctOrder}<strong>{position + 1}.</strong>{:else}<ChoiceShape {index} size="1.8em" />{/if}
              <span>{stage.question.choices[index]}</span>
              {#if stage.phase === "reveal" && !correctOrder}<strong class="votes">{stage.distribution[index] ?? 0}</strong>{/if}
            </li>
          {/each}
        </ul>
        {/if}
      </section>
    {:else if stage.phase === "leaderboard"}
      <section class="ranking">
        <h1>Classement</h1>
        <Standings standings={stage.top} />
      </section>
    {:else}
      <section class="podium">
        <h1>Podium</h1>
        <ol>
          {#each stage.podium as { name, score, rank }, place (name)}
            <li style:--place={place}>
              <span class="name">{name}</span>
              <span class="step"><strong>{rank}</strong>{score}</span>
            </li>
          {/each}
        </ol>
      </section>
    {/if}

    {#if game?.error}<p class="error" role="alert">{errorMessage(game.error)}</p>{/if}
  {/if}
</main>

<style>
  main {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 1.5rem;
    min-height: 100dvh;
    --inset: clamp(1.75rem, 3.5vw, 3.75rem);
    padding: var(--inset);
    font-size: clamp(1rem, 1.6vw, 1.6rem);
  }

  .notice {
    text-align: center;
  }

  .join {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-evenly;
    gap: 2rem;
  }

  .join p {
    margin: 0;
    font-size: 1.2em;
  }

  .join .pin {
    font-family: var(--font-display);
    font-size: clamp(3.5rem, 11vw, 13rem);
    font-weight: 900;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
    color: var(--ampoule);
  }

  /* La question occupe exactement l'écran : 2/3 pour l'énoncé et l'image, 1/3 pour les réponses, ou plus si leur texte est long. */
  .question {
    display: grid;
    height: calc(100dvh - 2 * var(--inset));
    grid-template-rows: minmax(min-content, 2fr) minmax(min-content, 1fr);
    gap: 1.25rem;
  }

  .stage {
    position: relative;
    display: grid;
    align-items: center;
    overflow: hidden;
    border-radius: var(--radius);
  }

  .stage.illustrated {
    align-items: start;
  }

  /* L'image entière, sans recadrage, derrière l'énoncé. */
  .stage img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .stage header {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 2rem;
    padding: 1rem 1.5rem;
    font-size: clamp(1.4rem, 2.8vw, 3rem);
  }

  /* Lisible quelle que soit l'image derrière. */
  .illustrated header {
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--encre) 82%, transparent);
  }

  .stage h1 {
    margin: 0;
    font-size: clamp(2rem, 5vw, 5.5rem);
    font-stretch: 100%;
  }

  .stage.illustrated h1 {
    font-size: clamp(1.6rem, 3.2vw, 3.5rem);
  }

  /* Un énoncé long se lit mieux dans la police de texte, et laisse la place aux réponses. */
  .stage.long h1 {
    font-family: var(--font);
    font-size: clamp(1.2rem, 2.4vw, 2.6rem);
    font-weight: 700;
  }

  .choices {
    display: grid;
    grid-template-columns: 1fr 1fr;
    grid-auto-rows: 1fr;
    gap: 1rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .choices li {
    display: flex;
    align-items: center;
    gap: 0.7em;
    overflow: hidden;
    padding: 0.75rem 1.5rem 1.25rem;
    font-size: clamp(1.1rem, 2.4vw, 2.5rem);
    line-height: 1.2;
  }

  .choices.long li {
    font-size: clamp(0.95rem, 1.5vw, 1.7rem);
  }

  .choices li.correct {
    outline: 0.3rem solid var(--ampoule);
    outline-offset: 0.2rem;
  }

  .question.cloud {
    grid-template-rows: auto 1fr;
  }

  ul.cloud {
    display: flex;
    flex-wrap: wrap;
    align-content: center;
    align-items: center;
    justify-content: center;
    gap: 0.5rem 1.5rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  ul.cloud li {
    font-family: var(--font-display);
    font-weight: 800;
    line-height: 1.2;
  }

  ul.cloud li:first-child {
    color: var(--ampoule);
  }

  .writing {
    align-self: center;
    margin: 0;
    font-size: 1.5em;
    text-align: center;
  }

  .votes {
    margin-left: auto;
    font-family: var(--font-display);
    font-size: 1.3em;
    font-weight: 900;
    font-variant-numeric: tabular-nums;
  }

  .ranking {
    display: grid;
    gap: 1.5rem;
    width: min(46rem, 100%);
    margin: 0 auto;
    font-size: 1.25em;
  }

  .ranking h1,
  .podium h1 {
    margin: 0;
    font-size: clamp(2rem, 5vw, 5rem);
    font-stretch: 150%;
  }

  .podium {
    display: grid;
    flex: 1;
    grid-template-rows: auto 1fr;
    gap: 1rem;
  }

  .podium ol {
    display: flex;
    align-items: end;
    justify-content: center;
    gap: clamp(0.4rem, 1vw, 1rem);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  /* Le premier au centre : 4e, 2e, 1er, 3e, 5e. */
  .podium li {
    display: grid;
    flex: 0 1 16rem;
    gap: 0.5rem;
    min-width: 0;
    text-align: center;
  }

  .podium li:nth-child(2) {
    order: -1;
  }

  .podium li:nth-child(4) {
    order: -2;
  }

  .podium .name {
    overflow: hidden;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
    animation: appear 0.3s calc((4 - var(--place)) * 0.5s + 0.5s) backwards;
  }

  /* Les marches montent l'une après l'autre, la première en dernier. */
  .step {
    display: grid;
    align-content: start;
    height: calc(58vh - var(--place) * 9vh);
    border-radius: var(--radius) var(--radius) 0 0;
    padding-top: 1rem;
    font-variant-numeric: tabular-nums;
    background: var(--loge);
    transform-origin: bottom;
    animation: rise 0.6s calc((4 - var(--place)) * 0.5s) cubic-bezier(0.2, 0.9, 0.3, 1) backwards;
  }

  .step strong {
    font-family: var(--font-display);
    font-size: clamp(2.5rem, 6vw, 6rem);
    font-weight: 900;
    line-height: 1;
  }

  li:first-child .step {
    background: var(--ampoule);
    color: var(--encre);
  }

  @keyframes rise {
    from {
      transform: scaleY(0);
    }
  }

  @keyframes appear {
    from {
      opacity: 0;
    }
  }

  .error {
    text-align: center;
  }
</style>
