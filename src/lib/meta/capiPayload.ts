export type CapiEvent = "LeadSubmitted" | "QualifiedLead" | "Purchase";

export function buildCapiPayload(event: CapiEvent, ctwaClid: string, wabaId: string, eventTimeSec: number, testCode?: string) {
  return {
    data: [
      {
        event_name: event,
        event_time: eventTimeSec,
        action_source: "business_messaging",
        messaging_channel: "whatsapp",
        user_data: { whatsapp_business_account_id: wabaId, ctwa_clid: ctwaClid },
      },
    ],
    ...(testCode ? { test_event_code: testCode } : {}),
  };
}
