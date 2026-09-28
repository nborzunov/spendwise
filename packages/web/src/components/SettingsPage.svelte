<script lang="ts">
  import Cmd from "./Cmd.svelte";
  import Dash from "./Dash.svelte";
  import Nav from "./Nav.svelte";
  import { money } from "../lib/format";
  import { appVersion } from "../lib/release";
  import type { TicketStore } from "../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  let s = $derived(store.snapshot);
  let archived = $derived(
    s.archivedCategories.length > 0 || s.archivedInvestmentCategories.length > 0,
  );

  function toggle(id: string, enabled: boolean): void {
    void store.mutate(`/features/${id}`, { method: "PATCH", body: { enabled: !enabled } });
  }
</script>

<Nav {store} active="settings" />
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

{#if archived}
  <Dash />
  <p class="brand">ARCHIVED</p>
  <Dash />
  {#each s.archivedCategories as category (category.id)}
    <button
      type="button"
      class="line row"
      aria-label={category.name}
      onclick={() => store.openCategory(category.id, "expense")}
    >
      <span>{category.name}</span><span></span>
    </button>
  {/each}
  {#each s.archivedInvestmentCategories as category (category.id)}
    <button
      type="button"
      class="line row"
      aria-label={category.name}
      onclick={() => store.openCategory(category.id, "investment")}
    >
      <span>{category.name}</span><span></span>
    </button>
  {/each}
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

{#if store.status}
  <p class="notice" role="status">{store.status}</p>
{/if}
