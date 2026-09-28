<script lang="ts">
  import Cmd from "./Cmd.svelte";
  import Dash from "./Dash.svelte";
  import Nav from "./Nav.svelte";
  import { requestSignOut } from "../lib/api";
  import { money } from "../lib/format";
  import { appVersion } from "../lib/release";
  import type { TicketStore } from "../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  let s = $derived(store.snapshot);
  let archivedCount = $derived(s.archivedCategories.length + s.archivedInvestmentCategories.length);
  let signOutError = $state("");

  function toggle(id: string, enabled: boolean): void {
    void store.mutate(`/features/${id}`, { method: "PATCH", body: { enabled: !enabled } });
  }

  async function onSignOut(): Promise<void> {
    signOutError = "";
    if (await requestSignOut()) {
      location.reload();
      return;
    }
    signOutError = "Could not sign out.";
  }
</script>

<Nav {store} active="settings" />
<p class="brand">ACCOUNT</p>
<p class="muted">Email</p>
<p class="line"><span>{store.user.email}</span></p>
<button type="button" class="line row" aria-label="Sign out" onclick={() => void onSignOut()}>
  <span>Sign out</span><span></span>
</button>

<p class="brand">FEATURES</p>
<Dash />

{#each s.features as feature (feature.id)}
  <button type="button" class="line choice" onclick={() => toggle(feature.id, feature.enabled)}>
    <span>{feature.name}</span><span>{feature.enabled ? "ON" : "OFF"}</span>
  </button>

  {#if feature.id === "cash" && feature.enabled}
    <div class="under">
      {#if s.canSetOpening}
        {#if s.openingSet}
          <button type="button" class="line row" onclick={() => store.openOverlay("opening")}>
            <span>Opening</span><span>{money(s.opening)}</span>
          </button>
        {:else}
          <p class="muted">Opening is optional.</p>
          <p><Cmd label="Set Opening" onclick={() => store.openOverlay("opening")} /></p>
        {/if}
      {/if}
    </div>
  {/if}

  {#if feature.id === "recurrentIncome" && feature.enabled}
    <div class="under">
      {#if s.recurrentIncome}
        <button type="button" class="line row" onclick={() => store.openOverlay("recurrent")}>
          <span>{s.recurrentIncome.description}</span><span>{money(s.recurrentIncome.amount)}</span>
        </button>
      {:else}
        <p>
          <Cmd
            label="Add"
            ariaLabel="Add Recurrent Income"
            onclick={() => store.openOverlay("recurrent")}
          />
        </p>
      {/if}
    </div>
  {/if}
{/each}

{#if archivedCount > 0}
  <Dash />
  <button
    type="button"
    class="line row"
    aria-label="Archived"
    onclick={() => store.openOverlay("archived")}
  >
    <span>Archived</span><span>{archivedCount}</span>
  </button>
{/if}

<Dash />
<button
  type="button"
  class="line row"
  aria-label="Version {appVersion}"
  onclick={() => store.go("version")}
>
  <span>Version</span><span>{appVersion}</span>
</button>

{#if signOutError || store.status}
  <p class="notice" role="status">{signOutError || store.status}</p>
{/if}
