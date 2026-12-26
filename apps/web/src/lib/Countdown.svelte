<script lang="ts">
  import Bulbs from "./Bulbs.svelte";

  // L'échéance est absolue, à l'heure du serveur : `offset` corrige l'écart avec l'horloge de cet appareil.
  // `bulbs` ajoute la rampe de l'écran public, qui s'éteint avec le temps.
  interface Props {
    deadline: number;
    offset: number;
    bulbs?: boolean;
  }

  let { deadline, offset, bulbs = false }: Props = $props();
  let now = $state(Date.now());
  const left = $derived(Math.max(0, deadline - now - offset));
  const remaining = $derived(Math.ceil(left / 1000));
  // shortcut: la rampe part du temps restant à l'affichage, donc pleine après un rechargement ; ajouter la durée au protocole si ça gêne.
  // svelte-ignore state_referenced_locally
  const total = left;

  $effect(() => {
    const timer = setInterval(() => {
      now = Date.now();
    }, 200);
    return () => {
      clearInterval(timer);
    };
  });
</script>

{#if bulbs}<Bulbs lit={Math.min(1, left / Math.max(1, total))} />{/if}
<span class={{ urgent: remaining <= 5 }} role="timer" aria-label="{remaining} secondes restantes">{remaining}</span>

<style>
  span {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 2.6em;
    height: 2.6em;
    border-radius: 50%;
    font-family: var(--font-display);
    font-weight: 900;
    font-variant-numeric: tabular-nums;
    background: var(--ampoule);
    color: var(--encre);
  }

  /* Les cinq dernières secondes : la lampe s'inverse. */
  .urgent {
    background: var(--encre);
    color: var(--ampoule);
    box-shadow: inset 0 0 0 0.2em var(--ampoule);
  }
</style>
