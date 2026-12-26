<script lang="ts">
  import { toString as qrSvg } from "qrcode";

  interface Props {
    url: string;
    alt: string;
  }

  let { url, alt }: Props = $props();
  const svg = $derived(qrSvg(url, { type: "svg", margin: 1 }));
</script>

{#await svg then image}
  <img src="data:image/svg+xml;utf8,{encodeURIComponent(image)}" {alt} />
{/await}

<style>
  img {
    width: min(18rem, 60vw);
    border-radius: var(--radius);
    background: #fff;
  }
</style>
