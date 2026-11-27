// Hindi voice parsing for Bolo Khata.
//
// Handles spoken Hindi/Hinglish such as:
//   "Ramesh ko 500 udhaar"            -> udhaar_given, Ramesh, 500
//   "Sita se 200 jama"               -> payment_received, Sita, 200
//   "5 kilo chini becha"             -> stock_sold, 5 kilo Chini, amount from price
//   "Anil ko paanch sau udhaar"      -> udhaar_given, Anil, 500
//   "Geeta se do hazaar jama"        -> payment_received, Geeta, 2000
//
// The parsed result is ALWAYS shown for confirm/edit before saving —
// voice input is never trusted blindly.

export interface ParsedVoice {
  raw: string;
  intent: "udhaar_given" | "payment_received" | "stock_sold" | "unknown";
  customerName: string;
  amount: number | null;
  item: string;
  qty: number | null;
  note: string;
}

const ONES: Record<string, number> = {
  ek: 1, do: 2, teen: 3, chaar: 4, char: 4, paanch: 5, panch: 5,
  chhah: 6, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10,
  gyarah: 11, barah: 12, terah: 13, chaudah: 14, pandrah: 15,
  solah: 16, satrah: 17, atharah: 18, unnees: 19, bees: 20,
  tees: 30, chaalis: 40, chalis: 40, pachas: 50, pachaas: 50,
  saath: 60, sattar: 70, assi: 80, nabbe: 90,
  dedh: 1.5, dhai: 2.5, dhaai: 2.5,
};

const MULT: Record<string, number> = { sau: 100, so: 100, hazaar: 1000, hazar: 1000, lakh: 100000 };

/** Parse a run of Hindi number words ("paanch sau", "do hazaar", "dedh sau"). */
function parseHindiNumber(words: string[]): number | null {
  let total = 0;
  let current = 0;
  let seen = false;
  for (const w of words) {
    if (w in ONES) {
      current += ONES[w];
      seen = true;
    } else if (w in MULT) {
      if (current === 0) current = 1;
      total += current * MULT[w];
      current = 0;
      seen = true;
    } else if (/^\d+(\.\d+)?$/.test(w)) {
      current += parseFloat(w);
      seen = true;
    } else if (seen) {
      break; // number phrase ended
    }
  }
  if (!seen) return null;
  return total + current;
}

/** Find an amount: digits first, then Hindi number words. */
function findAmount(text: string): number | null {
  const digit = text.match(/(\d+(?:[.,]\d+)?)/);
  if (digit) return parseFloat(digit[1].replace(",", ""));
  const words = text.toLowerCase().split(/[\s,]+/);
  for (let i = 0; i < words.length; i++) {
    const n = parseHindiNumber(words.slice(i));
    if (n !== null) return n;
  }
  return null;
}

function findName(text: string, names: string[]): string {
  const lower = text.toLowerCase();
  const words = lower.split(/[\s,]+/);
  // 1. Full-name substring, longest match wins ("Ramesh Kumar" beats "Ramesh").
  const sorted = [...names].sort((a, b) => b.length - a.length);
  for (const n of sorted) {
    if (lower.includes(n.toLowerCase())) return n;
  }
  // 2. First name as a whole word ("Anil ko ..." -> "Anil Sahoo").
  for (const n of sorted) {
    const first = n.toLowerCase().split(" ")[0];
    if (words.includes(first)) return n;
  }
  // 3. Word immediately BEFORE "ko"/"se" — in Hindi the name comes first
  //    ("Ramesh ko 500 udhaar", "Sita se 200 jama").
  const before = lower.match(/([a-z\u0900-\u097F]+)\s+(ko|se)\b/);
  if (before) return before[1];
  // 4. Last resort: word after "ko"/"se".
  const after = lower.match(/(?:ko|se)\s+([a-z\u0900-\u097F]+)/);
  if (after) return after[1];
  return "";
}

function findItem(text: string, items: string[]): { item: string; qty: number | null } {
  const lower = text.toLowerCase();
  const sorted = [...items].sort((a, b) => b.length - a.length);
  for (const name of sorted) {
    const base = name.toLowerCase().split(" (")[0]; // "Chini (Sugar)" -> "chini"
    if (lower.includes(base)) {
      // qty: number right before the item word ("5 kilo chini", "2 sabun").
      const idx = lower.indexOf(base);
      const before = lower.slice(0, idx);
      const qMatch = before.match(/(\d+(?:\.\d+)?)\s*(kilo|kg|litre|liter|packet|piece|pc)?\s*$/);
      let qty: number | null = null;
      if (qMatch) qty = parseFloat(qMatch[1]);
      else {
        const wMatch = before.trim().split(/\s+/).slice(-3);
        qty = parseHindiNumber(wMatch);
      }
      return { item: name, qty: qty ?? 1 };
    }
  }
  return { item: "", qty: null };
}

export function parseVoice(
  raw: string,
  customerNames: string[],
  stockNames: string[]
): ParsedVoice {
  const text = raw.trim();
  const lower = text.toLowerCase();
  let intent: ParsedVoice["intent"] = "unknown";
  if (/(jama|bhugtan|chukaya|chuka diya|payment|vasool)/.test(lower)) {
    intent = "payment_received";
  } else if (/(becha|bika|bik gaya|sell|sold|bech)/.test(lower)) {
    intent = "stock_sold";
  } else if (/(udhaar|udhar|credit|dena hai|diya|liye)/.test(lower)) {
    intent = "udhaar_given";
  }

  const customerName = findName(text, customerNames);
  const { item, qty } = findItem(text, stockNames);
  let amount = findAmount(text);

  // "5 kilo chini becha": amount = qty x price is computed by the UI from
  // stock price when the parser only found a quantity. Keep amount null here
  // and let the confirm screen fill it.
  if (intent === "stock_sold" && qty !== null && item) {
    const qtyWords = new RegExp(`\\b${qty}\\b`);
    if (qtyWords.test(lower)) {
      // If the only number is the quantity, it is not the amount.
      const nums = lower.match(/\d+/g) || [];
      if (nums.length <= 1) amount = null;
    }
  }

  return {
    raw: text,
    intent,
    customerName,
    amount,
    item,
    qty,
    note: text,
  };
}

// Minimal check for the Web Speech API (Chrome/Edge only).
export function speechSupported(): boolean {
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function startListening(
  onResult: (transcript: string) => void,
  onError: (msg: string) => void,
  onEnd: () => void
): (() => void) | null {
  const w = window as unknown as Record<string, unknown>;
  const Rec = (w.SpeechRecognition || w.webkitSpeechRecognition) as
    | (new () => any)
    | undefined;
  if (!Rec) {
    onError("Is browser me voice input nahi chalta. Chrome use karein.");
    return null;
  }
  const rec = new Rec();
  rec.lang = "hi-IN";
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  rec.continuous = false;
  rec.onresult = (e: any) => {
    const t = Array.from(e.results)
      .map((r: any) => r[0].transcript)
      .join(" ");
    onResult(t);
  };
  rec.onerror = (e: any) => onError("Mic error: " + (e.error || "unknown"));
  rec.onend = onEnd;
  try {
    rec.start();
  } catch {
    onError("Mic start nahi hua. Dobara try karein.");
    return null;
  }
  return () => {
    try {
      rec.stop();
    } catch {
      /* ignore */
    }
  };
}
