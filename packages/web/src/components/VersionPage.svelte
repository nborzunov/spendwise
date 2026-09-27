<script lang="ts">
  import Dash from "./Dash.svelte";
  import Nav from "./Nav.svelte";
  import { appVersion, formatReleaseDate, releases } from "../lib/release";
  import type { TicketStore } from "../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();
</script>

<Nav {store} active="settings" />
<p class="brand">VERSION</p>
<h1>{appVersion}</h1>
<Dash />

{#each releases as release (release.version)}
  <section class="release">
    <p class="line">
      <span>{release.version}</span><span>{formatReleaseDate(release.date)}</span>
    </p>
    <ul class="notes" aria-label="Changes in {release.version}">
      {#each release.changes as change (change)}
        <li>{change}</li>
      {/each}
    </ul>
  </section>
{/each}
