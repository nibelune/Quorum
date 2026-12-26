<script lang="ts">
  import { resolve } from "$app/paths";
  import Bulbs from "$lib/Bulbs.svelte";
  import ChoiceShape from "$lib/ChoiceShape.svelte";
</script>

<main class="on-air">
  <Bulbs />
  <div class="title">
    <h1>Quorum</h1>
    <p>Le quiz en direct : l'animateur projette, la salle répond depuis son téléphone.</p>
    <nav>
      <a class="button primary" href={resolve("/play")}>Rejoindre une partie</a>
      <a class="button" href={resolve("/dashboard")}>Espace animateur</a>
    </nav>
  </div>
  <!-- Le plateau : les quatre pupitres des réponses. -->
  <div class="set" aria-hidden="true">
    {#each [0, 1, 2, 3] as index (index)}
      <div class="lectern" style:--color="var(--choice-{index})"><ChoiceShape {index} size="45%" /></div>
    {/each}
  </div>
</main>

<style>
  main {
    display: grid;
    grid-template-rows: 1fr auto;
    gap: 2rem;
    min-height: 100dvh;
    padding: clamp(2rem, 5vw, 4.5rem) clamp(1.75rem, 6vw, 6rem) clamp(1.75rem, 3.5vw, 3.75rem);
  }

  .title {
    align-self: center;
  }

  h1 {
    margin: 0;
    font-size: 12.4vw;
    font-weight: 900;
    font-stretch: 150%;
    line-height: 0.9;
    letter-spacing: -0.03em;
    color: var(--ampoule);
  }

  p {
    max-width: 34ch;
    margin: 1.5rem 0 2rem;
    font-size: clamp(1.2rem, 2vw, 1.7rem);
    line-height: 1.35;
  }

  nav {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
  }

  .button {
    padding: 0.9rem 1.8rem;
    font-size: 1.15rem;
  }

  .set {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: clamp(0.5rem, 2vw, 2rem);
  }

  .set .lectern {
    display: grid;
    place-items: center;
    height: clamp(5rem, 24vh, 14rem);
  }
</style>
