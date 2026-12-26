<script lang="ts">
  // La rampe d'ampoules autour de l'écran. `lit` est la part encore allumée : pendant une question, le temps qui reste.
  interface Props {
    lit?: number;
  }

  let { lit = 1 }: Props = $props();

  const BULBS = 96;
  const count = $derived(Math.ceil(lit * BULBS));
  // Un tiret de longueur nulle à bouts ronds dessine un point : une ampoule par unité de `pathLength`.
  const dashes = $derived(`${"0 1 ".repeat(count)}0 ${String(BULBS)}`);
</script>

<svg aria-hidden="true">
  <rect class="socket" pathLength={BULBS} stroke-dasharray="0 1" />
  {#if count > 0}<rect class="bulb" pathLength={BULBS} stroke-dasharray={dashes} />{/if}
</svg>

<style>
  svg {
    --size: clamp(0.45rem, 0.9vw, 0.9rem);
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  rect {
    x: calc(var(--size) * 1.4);
    y: calc(var(--size) * 1.4);
    width: calc(100% - var(--size) * 2.8);
    height: calc(100% - var(--size) * 2.8);
    fill: none;
    stroke-linecap: round;
    stroke-width: var(--size);
  }

  .socket {
    stroke: var(--loge);
  }

  .bulb {
    stroke: var(--ampoule);
  }
</style>
