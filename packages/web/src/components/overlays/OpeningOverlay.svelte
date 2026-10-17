<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import Cmd from "../Cmd.svelte";
  import Dash from "../Dash.svelte";
  import OverlayTitle from "./OverlayTitle.svelte";
  import { summaryQueryOptions } from "../../lib/queries";
  import type { TicketStore } from "../../lib/store.svelte";

  let { store }: { store: TicketStore } = $props();

  const summaryQuery = createQuery(() => summaryQueryOptions(store.month));
  let set = $derived(summaryQuery.data?.openingSet ?? false);
  let opening = $derived(summaryQuery.data?.opening ?? 0);
  let form: HTMLFormElement;

  function onSubmit(event: SubmitEvent): void {
    event.preventDefault();
    const data = new FormData(form);
    void store.saveOpening(Number(data.get("opening")));
  }
</script>

<OverlayTitle {store} title="OPENING" />
<Dash />
<p class="muted">
  {set
    ? "Cash at the start of this Month."
    : "Optional. Cash at the start of this Month. Close or Not now to leave it unset (0)."}
</p>
<form bind:this={form} aria-label="Set Opening" onsubmit={onSubmit}>
  <label
    >Opening<input type="number" name="opening" step="0.01" value={set ? opening : ""} /></label
  >
  <div class="actions">
    <Cmd label="Save" onclick={() => form.requestSubmit()} />
    {#if !set}
      <Cmd label="Not now" onclick={() => store.closeOverlay()} />
    {/if}
  </div>
</form>
{#if store.status}
  <p class="notice" role="status">{store.status}</p>
{/if}
