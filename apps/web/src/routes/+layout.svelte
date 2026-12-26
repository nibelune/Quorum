<script lang="ts">
  import type { Snippet } from "svelte";
  import "@fontsource-variable/anybody/wdth.css";
  import "@fontsource-variable/familjen-grotesk";
  import "../app.css";

  interface Props {
    children: Snippet;
  }

  let { children }: Props = $props();
</script>

{@render children()}
