<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import Cmd from "../Cmd.svelte";
  import Dash from "../Dash.svelte";
  import OverlayTitle from "./OverlayTitle.svelte";
  import { featureOn } from "../../lib/ledger";
  import { featuresQueryOptions } from "../../lib/queries";
  import type { TicketStore } from "../../lib/store.svelte";

  let { store, kind }: { store: TicketStore; kind: "expense" | "investment" } = $props();

  const featuresQuery = createQuery(() => featuresQueryOptions());

  let title = $derived(kind === "expense" ? "NEW EXPENSE CATEGORY" : "NEW INVESTMENT CATEGORY");
  let capLabel = $derived(kind === "expense" ? "Default Limit" : "Default Target");
  let showCap = $derived(kind === "investment" || featureOn(featuresQuery.data ?? [], "limits"));
  let formLabel = $derived(kind === "expense" ? "New Expense Category" : "New Investment Category");
  let form: HTMLFormElement;
  let saving = $state(false);

  async function onSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (saving) {
      return;
    }
    saving = true;
    try {
      const data = new FormData(form);
      await store.createCategory(kind, {
        name: String(data.get("name") ?? ""),
        cap: Number(data.get("cap") ?? 0),
      });
    } finally {
      saving = false;
    }
  }
</script>

<OverlayTitle {store} title={title} />
<Dash />
<form bind:this={form} aria-label={formLabel} onsubmit={onSubmit}>
  <label>Name<input type="text" name="name" value="" /></label>
  {#if showCap}
    <label>{capLabel}<input type="number" name="cap" step="0.01" value={0} /></label>
    <p class="muted">{capLabel} becomes this Month's copy.</p>
  {/if}
  <div class="actions">
    <Cmd label="Save" onclick={() => form.requestSubmit()} />
  </div>
</form>
{#if store.status}
  <p class="notice" role="status">{store.status}</p>
{/if}
