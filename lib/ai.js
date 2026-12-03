import 'server-only';

// Provider-agnostic invoice extraction. Returns the parsed JSON object.

export const INVOICE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    document_type: { type: 'string', enum: ['invoice', 'credit_note', 'receipt', 'statement', 'quote', 'other'] },
    supplier_name: { type: ['string', 'null'] },
    supplier_vat_number: { type: ['string', 'null'] },
    invoice_number: { type: ['string', 'null'] },
    invoice_date: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
    due_date: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
    currency: { type: ['string', 'null'], description: 'ISO code, e.g. GBP' },
    net_amount: { type: ['number', 'null'] },
    vat_amount: { type: ['number', 'null'] },
    total_amount: { type: ['number', 'null'] },
    vat_treatment: {
      type: 'string',
      enum: ['standard', 'reduced', 'zero', 'exempt', 'no_vat', 'reverse_charge', 'mixed', 'unknown'],
    },
    description: { type: ['string', 'null'], description: 'Short summary of what was bought' },
    suggested_account_id: { type: ['string', 'null'] },
    suggested_tax_code_id: { type: ['string', 'null'] },
    confidence: { type: 'number', description: '0 to 1, how sure you are about the extracted numbers and fields' },
    notes: { type: ['string', 'null'], description: 'Anything odd the bookkeeper should check' },
  },
  required: [
    'document_type', 'supplier_name', 'supplier_vat_number', 'invoice_number', 'invoice_date', 'due_date',
    'currency', 'net_amount', 'vat_amount', 'total_amount', 'vat_treatment', 'description',
    'suggested_account_id', 'suggested_tax_code_id', 'confidence', 'notes',
  ],
};

export function buildPrompt({ accounts, taxCodes, rule }) {
  const acc = accounts?.length
    ? accounts.map((a) => `${a.id} | ${a.name} (${a.type})`).join('\n')
    : '(not available)';
  const tax = taxCodes?.length ? taxCodes.map((t) => `${t.id} | ${t.name}`).join('\n') : '(not available)';
  return `You are a careful UK bookkeeper. Read the attached supplier document and extract its data.

Rules:
- Amounts are plain numbers (no currency symbols). If there are several VAT rates, sum them.
- net_amount + vat_amount should equal total_amount. Never invent numbers; use null if not shown.
- Dates as YYYY-MM-DD. UK documents use day/month order.
- vat_treatment: reverse_charge if the invoice says so (e.g. EU/overseas services or CIS reverse charge).
- If it is not a purchase invoice (statement, receipt, quote, marketing), set document_type accordingly.
- suggested_account_id: pick the best expense account ID from the list below, or null.
- suggested_tax_code_id: pick the matching purchase VAT code ID from the list below, or null.
${rule ? `- This supplier has a saved rule: account ${rule.account_qbo_id}, VAT code ${rule.tax_code_qbo_id}. Use these unless clearly wrong.\n` : ''}- confidence: lower it if the scan is poor, numbers don't add up, or fields are unclear.

Chart of accounts (ID | Name (Type)):
${acc}

VAT codes (ID | Name):
${tax}`;
}

function parseJson(text) {
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) throw new Error('AI returned no JSON');
  return JSON.parse(m[0]);
}

async function anthropic({ model, apiKey, pdfBase64, prompt }) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      max_tokens: 1500,
      tools: [{ name: 'record_invoice', description: 'Record the extracted invoice data', input_schema: INVOICE_SCHEMA }],
      tool_choice: { type: 'tool', name: 'record_invoice' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 } },
            { type: 'text', text: prompt },
          ],
        },
      ],
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Claude ${res.status}: ${json?.error?.message || res.statusText}`);
  const tool = json.content?.find((c) => c.type === 'tool_use');
  if (!tool) throw new Error('Claude returned no data');
  return { data: tool.input, usage: json.usage };
}

async function openai({ model, apiKey, pdfBase64, prompt }) {
  const res = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      input: [
        {
          role: 'user',
          content: [
            { type: 'input_file', filename: 'invoice.pdf', file_data: `data:application/pdf;base64,${pdfBase64}` },
            { type: 'input_text', text: prompt },
          ],
        },
      ],
      text: { format: { type: 'json_schema', name: 'invoice', schema: INVOICE_SCHEMA, strict: true } },
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${json?.error?.message || res.statusText}`);
  const text =
    json.output_text ||
    json.output?.flatMap((o) => o.content || []).find((c) => c.type === 'output_text')?.text;
  return { data: parseJson(text), usage: json.usage };
}

async function google({ model, apiKey, pdfBase64, prompt }) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'x-goog-api-key': apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { inline_data: { mime_type: 'application/pdf', data: pdfBase64 } },
              { text: `${prompt}\n\nReply with JSON only, with exactly these keys: ${INVOICE_SCHEMA.required.join(', ')}.` },
            ],
          },
        ],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    }
  );
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${json?.error?.message || res.statusText}`);
  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || '';
  return { data: parseJson(text), usage: json.usageMetadata };
}

const PROVIDERS = { anthropic, openai, google };

// Stronger model used to re-check low-confidence results (same provider).
export const FALLBACK_MODEL = {
  anthropic: 'claude-sonnet-5-5',
  openai: null,
  google: null,
};

export async function extractInvoice({ provider, model, apiKey, pdfBase64, prompt }) {
  const fn = PROVIDERS[provider];
  if (!fn) throw new Error(`Unknown AI provider ${provider}`);
  return fn({ model, apiKey, pdfBase64, prompt });
}
