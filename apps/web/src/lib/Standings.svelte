<script lang="ts">
  import type { Standing } from "@quorum/protocol";

  interface Props {
    standings: Standing[];
    highlight?: string | undefined;
  }

  let { standings, highlight }: Props = $props();
</script>

<ol>
  {#each standings as { name, score, rank } (name)}
    <li class={{ highlight: name === highlight }}>
      <span class="rank">{rank}</span>
      <span class="name">{name}</span>
      <span class="score">{score}</span>
    </li>
  {/each}
</ol>

<style>
  ol {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: grid;
    grid-template-columns: 2.5em 1fr auto;
    align-items: baseline;
    border-bottom: 1px solid var(--line);
    padding: 0.45em 0.75em;
  }

  .highlight {
    border-radius: var(--radius);
    background: var(--surface);
  }

  .rank,
  .score {
    font-family: var(--font-display);
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .rank {
    color: var(--ink-muted);
  }

  li:first-child .rank,
  li:first-child .score {
    color: var(--brand);
  }

  .name {
    overflow: hidden;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
