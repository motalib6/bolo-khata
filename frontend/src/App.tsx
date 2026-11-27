import { useEffect, useMemo, useState } from "react";
import { api, Customer, Dashboard, StockItem, Tx } from "./api";
import { parseVoice, speechSupported, startListening, ParsedVoice } from "./voice";

type Tab = "dash" | "khata" | "stock" | "voice";

const TYPE_LABEL: Record<string, string> = {
  udhaar_given: "उधार दिया",
  payment_received: "जमा मिला",
  stock_sold: "बेचा",
};

const TYPE_COLOR: Record<string, string> = {
  udhaar_given: "#b91c1c",
  payment_received: "#15803d",
  stock_sold: "#1d4ed8",
};

function inr(n: number) {
  return "₹" + n.toLocaleString("en-IN");
}

export default function App() {
  const [tab, setTab] = useState<Tab>("dash");
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [stock, setStock] = useState<StockItem[]>([]);
  const [txs, setTxs] = useState<Tx[]>([]);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  const load = async () => {
    try {
      const [d, c, s, t] = await Promise.all([
        api.dashboard(),
        api.customers(),
        api.stock(),
        api.transactions(),
      ]);
      setDash(d);
      setCustomers(c);
      setStock(s);
      setTxs(t);
      setError("");
    } catch (e: any) {
      setError("API se connect nahi ho raha: " + e.message + " — kya backend chal raha hai?");
    }
  };

  useEffect(() => {
    load();
  }, []);

  const flash = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg(""), 4000);
  };

  return (
    <div className="app">
      <header>
        <h1>🎙️ बोलो खाता</h1>
        <p className="sub">Bolo Khata — kirana dukaan ka voice khata · Team Deen Tech</p>
      </header>

      {error && <div className="banner err">{error}</div>}
      {msg && <div className="banner ok">{msg}</div>}

      <nav className="tabs">
        <button className={tab === "dash" ? "active" : ""} onClick={() => setTab("dash")}>
          🏠 डैशबोर्ड
        </button>
        <button className={tab === "khata" ? "active" : ""} onClick={() => setTab("khata")}>
          📒 खाता
        </button>
        <button className={tab === "stock" ? "active" : ""} onClick={() => setTab("stock")}>
          📦 स्टॉक
        </button>
        <button className={tab === "voice" ? "active" : ""} onClick={() => setTab("voice")}>
          🎙️ बोलो
        </button>
      </nav>

      <main>
        {tab === "dash" && dash && (
          <DashboardView dash={dash} txs={txs} onRefresh={load} />
        )}
        {tab === "khata" && (
          <KhataView
            customers={customers}
            stock={stock}
            onSaved={() => {
              load();
              flash("✅ Entry save ho gayi");
            }}
          />
        )}
        {tab === "stock" && (
          <StockView
            stock={stock}
            customers={customers}
            onSaved={() => {
              load();
              flash("✅ Stock update ho gaya");
            }}
          />
        )}
        {tab === "voice" && (
          <VoiceView
            customers={customers}
            stock={stock}
            onSaved={() => {
              load();
              flash("✅ Voice entry save ho gayi");
            }}
          />
        )}
      </main>

      <footer>
        Prototype — voice: browser Web Speech API (Chrome). Production voice layer
        (Gnani/Sarvam) planned, no API key used here.
      </footer>
    </div>
  );
}

/* ---------------- Dashboard ---------------- */

function DashboardView({
  dash,
  txs,
}: {
  dash: Dashboard;
  txs: Tx[];
  onRefresh: () => void;
}) {
  return (
    <div>
      <div className="cards">
        <div className="card red">
          <div className="label">कुल उधार (बाकी)</div>
          <div className="big">{inr(dash.total_udhaar_outstanding)}</div>
          <div className="hint">Total udhaar outstanding</div>
        </div>
        <div className="card blue">
          <div className="label">स्टॉक की कीमत</div>
          <div className="big">{inr(dash.total_stock_value)}</div>
          <div className="hint">Total stock value</div>
        </div>
        <div className="card green">
          <div className="label">आज की एंट्री</div>
          <div className="big">{dash.today_transactions}</div>
          <div className="hint">Today's transactions</div>
        </div>
        <div className="card">
          <div className="label">ग्राहक</div>
          <div className="big">{dash.customer_count}</div>
          <div className="hint">Customers</div>
        </div>
      </div>

      {dash.low_stock.length > 0 && (
        <div className="section">
          <h2>⚠️ कम स्टॉक (Low stock)</h2>
          <ul className="list">
            {dash.low_stock.map((s) => (
              <li key={s.id}>
                {s.name} — <b>{s.qty} {s.unit}</b> bacha
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="section">
        <h2>🕐 हाल की एंट्री (Recent)</h2>
        <TxList txs={txs.slice(0, 8)} />
      </div>
    </div>
  );
}

function TxList({ txs }: { txs: Tx[] }) {
  if (txs.length === 0) return <p className="muted">Koi entry nahi hai.</p>;
  return (
    <ul className="list">
      {txs.map((t) => (
        <li key={t.id}>
          <span style={{ color: TYPE_COLOR[t.type] }}>●</span>{" "}
          <b>{t.customer_name}</b> — {TYPE_LABEL[t.type]}{" "}
          {t.item ? `· ${t.item}${t.qty ? ` (${t.qty})` : ""}` : ""} ·{" "}
          <b>{inr(t.amount)}</b>
          {t.note ? <span className="muted"> — {t.note}</span> : null}
          <span className="muted"> · {new Date(t.created_at).toLocaleString("en-IN")}</span>
        </li>
      ))}
    </ul>
  );
}

/* ---------------- Khata ---------------- */

function KhataView({
  customers,
  stock,
  onSaved,
}: {
  customers: Customer[];
  stock: StockItem[];
  onSaved: () => void;
}) {
  const [selected, setSelected] = useState<Customer | null>(null);
  const [ledger, setLedger] = useState<Tx[]>([]);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");

  const openCustomer = async (c: Customer) => {
    const full = await api.customer(c.id);
    setSelected(full);
    setLedger(full.ledger || []);
  };

  return (
    <div className="two-col">
      <div>
        <h2>📒 ग्राहक (Customers)</h2>
        <ul className="list customers">
          {customers.map((c) => (
            <li key={c.id} onClick={() => openCustomer(c)} className="clickable">
              <b>{c.name}</b>
              <span className={c.balance > 0 ? "bal-due" : "bal-ok"}>
                {c.balance > 0 ? `बाकी ${inr(c.balance)}` : "कुछ बाकी नहीं"}
              </span>
            </li>
          ))}
        </ul>
        <div className="form">
          <h3>नया ग्राहक जोड़ें</h3>
          <input
            placeholder="नाम (Name)"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <input
            placeholder="फोन (optional)"
            value={newPhone}
            onChange={(e) => setNewPhone(e.target.value)}
          />
          <button
            onClick={async () => {
              if (!newName.trim()) return;
              await api.addCustomer(newName.trim(), newPhone.trim());
              setNewName("");
              setNewPhone("");
              onSaved();
            }}
          >
            ➕ जोड़ें
          </button>
        </div>
      </div>

      <div>
        {selected ? (
          <>
            <h2>
              {selected.name} — बाकी:{" "}
              <span className={selected.balance > 0 ? "bal-due" : "bal-ok"}>
                {inr(selected.balance)}
              </span>
            </h2>
            <EntryForm
              customer={selected}
              stock={stock}
              onSaved={async () => {
                const full = await api.customer(selected.id);
                setSelected(full);
                setLedger(full.ledger || []);
                onSaved();
              }}
            />
            <h3>खाता (Ledger)</h3>
            <TxList txs={ledger} />
          </>
        ) : (
          <p className="muted">किसी ग्राहक पर क्लिक करके उसका खाता देखें।</p>
        )}
      </div>
    </div>
  );
}

function EntryForm({
  customer,
  stock,
  onSaved,
}: {
  customer: Customer;
  stock: StockItem[];
  onSaved: () => void;
}) {
  const [type, setType] = useState("udhaar_given");
  const [item, setItem] = useState("");
  const [qty, setQty] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");

  const save = async () => {
    const amt = parseFloat(amount);
    if (!amt || amt <= 0) {
      alert("रकम (amount) डालें");
      return;
    }
    await api.addTransaction({
      customer_id: customer.id,
      type,
      item: item || null,
      qty: qty ? parseFloat(qty) : null,
      amount: amt,
      note,
    });
    setAmount("");
    setNote("");
    setQty("");
    onSaved();
  };

  return (
    <div className="form">
      <h3>नई एंट्री</h3>
      <select value={type} onChange={(e) => setType(e.target.value)}>
        <option value="udhaar_given">उधार दिया (Udhaar given)</option>
        <option value="payment_received">जमा मिला (Payment received)</option>
        <option value="stock_sold">बेचा (Stock sold)</option>
      </select>
      {type === "stock_sold" && (
        <>
          <select value={item} onChange={(e) => setItem(e.target.value)}>
            <option value="">सामान चुनें…</option>
            {stock.map((s) => (
              <option key={s.id} value={s.name}>
                {s.name} — {inr(s.price)}/{s.unit} (stock: {s.qty})
              </option>
            ))}
          </select>
          <input
            type="number"
            placeholder="मात्रा (Qty)"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
          />
        </>
      )}
      {type !== "stock_sold" && (
        <input
          placeholder="सामान (optional, jaise Chini)"
          value={item}
          onChange={(e) => setItem(e.target.value)}
        />
      )}
      <input
        type="number"
        placeholder="रकम ₹ (Amount)"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
      <input
        placeholder="नोट (optional)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <button onClick={save}>💾 सेव करें</button>
    </div>
  );
}

/* ---------------- Stock ---------------- */

function StockView({
  stock,
  customers,
  onSaved,
}: {
  stock: StockItem[];
  customers: Customer[];
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("kg");
  const [qty, setQty] = useState("");
  const [price, setPrice] = useState("");
  const [sellItem, setSellItem] = useState("");
  const [sellQty, setSellQty] = useState("");
  const [sellCustomer, setSellCustomer] = useState("");

  const selected = stock.find((s) => s.name === sellItem);

  return (
    <div>
      <h2>📦 स्टॉक (Stock)</h2>
      <table className="table">
        <thead>
          <tr>
            <th>सामान</th>
            <th>मात्रा</th>
            <th>कीमत</th>
            <th>कुल कीमत</th>
          </tr>
        </thead>
        <tbody>
          {stock.map((s) => (
            <tr key={s.id} className={s.qty <= 5 ? "low" : ""}>
              <td>{s.name}</td>
              <td>
                {s.qty} {s.unit}
              </td>
              <td>{inr(s.price)}</td>
              <td>{inr(s.qty * s.price)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="two-col">
        <div className="form">
          <h3>🛒 बेचें (Sell)</h3>
          <select value={sellItem} onChange={(e) => setSellItem(e.target.value)}>
            <option value="">सामान चुनें…</option>
            {stock.map((s) => (
              <option key={s.id} value={s.name}>
                {s.name} — {inr(s.price)}/{s.unit} (stock: {s.qty})
              </option>
            ))}
          </select>
          <input
            type="number"
            placeholder="मात्रा (Qty)"
            value={sellQty}
            onChange={(e) => setSellQty(e.target.value)}
          />
          <select value={sellCustomer} onChange={(e) => setSellCustomer(e.target.value)}>
            <option value="">ग्राहक चुनें…</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <button
            onClick={async () => {
              if (!selected || !sellQty || !sellCustomer) {
                alert("सामान, मात्रा और ग्राहक चुनें");
                return;
              }
              await api.addTransaction({
                customer_id: parseInt(sellCustomer),
                type: "stock_sold",
                item: selected.name,
                qty: parseFloat(sellQty),
                amount: parseFloat(sellQty) * selected.price,
                note: `${sellQty} ${selected.unit} ${selected.name} becha`,
              });
              setSellQty("");
              onSaved();
            }}
          >
            💰 बेचें — {selected && sellQty ? inr(parseFloat(sellQty || "0") * selected.price) : "₹0"}
          </button>
          <p className="muted">बेचने पर स्टॉक अपने आप कम हो जाता है।</p>
        </div>

        <div className="form">
          <h3>➕ नया सामान जोड़ें</h3>
          <input placeholder="नाम, jaise Chini" value={name} onChange={(e) => setName(e.target.value)} />
          <select value={unit} onChange={(e) => setUnit(e.target.value)}>
            <option value="kg">kg</option>
            <option value="litre">litre</option>
            <option value="pc">pc</option>
            <option value="packet">packet</option>
          </select>
          <input type="number" placeholder="मात्रा (Qty)" value={qty} onChange={(e) => setQty(e.target.value)} />
          <input type="number" placeholder="कीमत ₹ (Price)" value={price} onChange={(e) => setPrice(e.target.value)} />
          <button
            onClick={async () => {
              if (!name.trim()) return;
              await api.addStock({
                name: name.trim(),
                unit,
                qty: parseFloat(qty || "0"),
                price: parseFloat(price || "0"),
              });
              setName("");
              setQty("");
              setPrice("");
              onSaved();
            }}
          >
            ➕ जोड़ें
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Voice ---------------- */

function VoiceView({
  customers,
  stock,
  onSaved,
}: {
  customers: Customer[];
  stock: StockItem[];
  onSaved: () => void;
}) {
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [parsed, setParsed] = useState<ParsedVoice | null>(null);
  const [error, setError] = useState("");
  // Confirm-form state
  const [fCustomer, setFCustomer] = useState("");
  const [fType, setFType] = useState("udhaar_given");
  const [fItem, setFItem] = useState("");
  const [fQty, setFQty] = useState("");
  const [fAmount, setFAmount] = useState("");
  const [fNote, setFNote] = useState("");

  const supported = speechSupported();
  const names = useMemo(() => customers.map((c) => c.name), [customers]);
  const stockNames = useMemo(() => stock.map((s) => s.name), [stock]);

  const applyParsed = (p: ParsedVoice) => {
    setParsed(p);
    setFCustomer(p.customerName);
    setFType(p.intent === "unknown" ? "udhaar_given" : p.intent);
    setFItem(p.item);
    setFQty(p.qty !== null ? String(p.qty) : "");
    // If an item + qty were heard but no real amount ("5 kilo chini becha",
    // "2 kilo atta udhaar"), suggest qty x unit price — user still confirms.
    let amount = p.amount;
    if (p.item && p.qty !== null) {
      const s = stock.find((x) => x.name === p.item);
      if (s && (amount === null || amount === p.qty)) {
        amount = p.qty * s.price;
      }
    }
    setFAmount(amount !== null ? String(amount) : "");
    setFNote(p.raw);
  };

  const toggleListen = () => {
    if (listening) return;
    setError("");
    setTranscript("");
    const stop = startListening(
      (t) => {
        setTranscript(t);
        applyParsed(parseVoice(t, names, stockNames));
      },
      (msg) => {
        setError(msg);
        setListening(false);
      },
      () => setListening(false)
    );
    if (stop) setListening(true);
  };

  const save = async () => {
    const cust = customers.find(
      (c) => c.name.toLowerCase() === fCustomer.trim().toLowerCase()
    );
    if (!cust) {
      setError("ग्राहक नहीं मिला — नाम सही चुनें या पहले Khata tab में ग्राहक जोड़ें।");
      return;
    }
    const amt = parseFloat(fAmount);
    if (!amt || amt <= 0) {
      setError("रकम (amount) डालें — voice से amount नहीं समझ आया तो हाथ से भरें।");
      return;
    }
    await api.addTransaction({
      customer_id: cust.id,
      type: fType,
      item: fItem || null,
      qty: fQty ? parseFloat(fQty) : null,
      amount: amt,
      note: fNote,
    });
    setParsed(null);
    setTranscript("");
    setFNote("");
    setFAmount("");
    onSaved();
  };

  return (
    <div>
      <h2>🎙️ बोलकर एंट्री करें</h2>
      <p className="muted">
        माइक दबाएँ और हिंदी में बोलें — जैसे <i>“Ramesh ko 500 udhaar”</i>,{" "}
        <i>“Sita se 200 jama”</i>, <i>“5 kilo chini becha”</i>। Voice सिर्फ Chrome
        में चलता है।
      </p>

      {!supported && (
        <div className="banner err">
          ⚠️ Is browser me voice input nahi chalta — Chrome (desktop ya Android) use karein.
          Neeche manual form se bhi entry kar sakte hain.
        </div>
      )}

      {error && <div className="banner err">{error}</div>}

      <button className={`mic ${listening ? "on" : ""}`} onClick={toggleListen} disabled={!supported}>
        {listening ? "🎙️ सुन रहा हूँ… बोलें" : "🎙️ बोलें (Mic)"}
      </button>

      {transcript && (
        <div className="section">
          <h3>आपने कहा:</h3>
          <p className="quote">“{transcript}”</p>
        </div>
      )}

      {parsed && (
        <div className="form confirm">
          <h3>✅ समझा गया — confirm करें (बदल भी सकते हैं)</h3>
          <label>
            ग्राहक
            <input
              list="cust-list"
              value={fCustomer}
              onChange={(e) => setFCustomer(e.target.value)}
              placeholder="ग्राहक का नाम"
            />
            <datalist id="cust-list">
              {names.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </label>
          <label>
            किस्म
            <select value={fType} onChange={(e) => setFType(e.target.value)}>
              <option value="udhaar_given">उधार दिया</option>
              <option value="payment_received">जमा मिला</option>
              <option value="stock_sold">बेचा</option>
            </select>
          </label>
          <label>
            सामान
            <input
              list="stock-list"
              value={fItem}
              onChange={(e) => setFItem(e.target.value)}
              placeholder="सामान (optional)"
            />
            <datalist id="stock-list">
              {stockNames.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </label>
          <label>
            मात्रा
            <input
              type="number"
              value={fQty}
              onChange={(e) => setFQty(e.target.value)}
              placeholder="Qty"
            />
          </label>
          <label>
            रकम ₹
            <input
              type="number"
              value={fAmount}
              onChange={(e) => setFAmount(e.target.value)}
              placeholder="Amount"
            />
          </label>
          <label>
            नोट
            <input value={fNote} onChange={(e) => setFNote(e.target.value)} />
          </label>
          <button onClick={save}>💾 सेव करें</button>
        </div>
      )}

      <div className="form">
        <h3>✍️ हाथ से एंट्री (Manual fallback)</h3>
        <p className="muted">Voice na chale to yahan se bhi entry kar sakte hain — Khata tab me bhi form hai।</p>
        <button
          onClick={() => {
            setParsed({
              raw: "",
              intent: "udhaar_given",
              customerName: "",
              amount: null,
              item: "",
              qty: null,
              note: "",
            });
            setFCustomer("");
            setFType("udhaar_given");
            setFItem("");
            setFQty("");
            setFAmount("");
            setFNote("");
          }}
        >
          ✍️ Manual form खोलें
        </button>
      </div>
    </div>
  );
}
