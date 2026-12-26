<script lang="ts">
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import type { Snippet } from "svelte";

  interface Props {
    children: Snippet;
  }

  let { children }: Props = $props();

  async function signOut() {
    await fetch("/api/auth/sign-out", { method: "POST" });
    await goto(resolve("/login"));
  }
</script>

<header class="on-air">
  <a class="logo" href={resolve("/dashboard")}>Quorum</a>
  <nav>
    <a href={resolve("/dashboard")}>Mes quiz</a>
    <a href={resolve("/dashboard/games")}>Mes parties</a>
  </nav>
  <button onclick={signOut}>Se déconnecter</button>
</header>
<main>
  {@render children()}
</main>

<style>
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem 1.75rem;
    padding: 0.9rem clamp(1rem, 4vw, 3rem);
    background: var(--background);
    color: var(--ink);
  }

  header a {
    text-decoration: none;
  }

  header .logo {
    color: var(--ampoule);
  }

  nav {
    display: flex;
    gap: 1.25rem;
  }

  nav a:hover {
    text-decoration: underline;
  }

  header button {
    margin-left: auto;
    background: transparent;
  }

  main {
    max-width: 60rem;
    margin: 0 auto;
    padding: 2.5rem clamp(1rem, 4vw, 3rem) 4rem;
  }
</style>
