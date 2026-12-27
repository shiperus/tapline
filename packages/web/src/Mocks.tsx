import { useState, type FormEvent } from 'react';

export interface MockRule {
  id: string; on: boolean; name: string; method: string;
  url: string; status: number; delay: number; body: string;
}
export type Draft = Omit<MockRule, 'id'> & { id?: string }

const METHODS = ['ANY', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const EMPTY: Draft = { on: true, name: '', method: 'GET', url: '', status: 200, delay: 0, body: '' };

const send = (method: string, id = '', rule?: Draft) =>
  fetch(`/api/v1/mocks${id && `/${id}`}`, {
    method,
    headers: { 'x-tapline': '1', ...(rule && { 'content-type': 'application/json' }) },
    body: rule && JSON.stringify(rule),
  }).catch(() => undefined);

export default function Mocks({ rules, draft, reload }: { rules: MockRule[]; draft?: Draft; reload: () => Promise<void> }) {
  const [form, setForm] = useState<Draft | undefined>(draft)
  const [captured, setCaptured] = useState(!!draft)
  const [error, setError] = useState('')

  const open = (rule?: Draft) => { setForm(rule); setCaptured(false); setError('') }
  const set = (patch: Partial<Draft>) => { setForm((f) => f && { ...f, ...patch }); setError('') }

  const save = async (ev: FormEvent) => {
    ev.preventDefault()
    if (!form) return
    const r = await send(form.id ? 'PUT' : 'POST', form.id, form)
    if (r?.status === 400) return setError('Check the URL, status and delay.')
    if (!r?.ok) return setError('Could not save the rule.')
    await reload()
    open()
  }

  const toggle = async (rule: MockRule) => {
    const r = await send('PUT', rule.id, { ...rule, on: !rule.on })
    if (!r?.ok) alert('Could not change the rule')
    await reload()
  }

  const remove = async (rule: MockRule) => {
    if (!confirm(`Delete "${rule.name}"?`)) return
    const r = await send('DELETE', rule.id)
    if (!r?.ok) alert('Could not delete the rule')
    if (form?.id === rule.id) open()
    await reload()
  }

  return (
    <main className="mocks">
      <div className="mocks-top">
        <div>
          <h1>Mock rules</h1>
          <p className="muted">Return a fake response for a URL you choose. The real server is not contacted.</p>
        </div>
        <button type="button" className="action primary" onClick={() => open(EMPTY)}>New rule</button>
      </div>

      <div className="mocks-cols">
        <section>
          <h2>Your rules <span className="muted">{rules.filter((r) => r.on).length} of {rules.length} on</span></h2>
          {rules.length === 0 && <p className="muted">No rules yet. Click New rule, or open a request in Traffic and click Mock this.</p>}
          {rules.map((r) => (
            <div key={r.id} className={form?.id === r.id ? 'rule editing' : 'rule'}>
              <button type="button" role="switch" aria-checked={r.on} aria-label={`Use rule ${r.name}`} className="switch" onClick={() => toggle(r)}><span /></button>
              <div className="rule-main">
                <strong>{r.name}</strong>
                <div><span className={`m m-${r.method.toLowerCase()}`}>{r.method}</span> <code>{r.url}</code></div>
              </div>
              <div className="rule-status">
                <span className={`s s-${Math.floor(r.status / 100)}`}>{r.status}</span>
                <span className="muted">{r.delay ? `${r.delay} ms delay` : 'No delay'}</span>
              </div>
              <button type="button" className="action" aria-label={`Edit ${r.name}`} onClick={() => open(r)}>Edit</button>
              <button type="button" className="action danger" aria-label={`Delete ${r.name}`} onClick={() => remove(r)}>Delete</button>
            </div>
          ))}
          <p className="muted">If two rules match the same request, the newest one is used.</p>
        </section>

        <section>
          {!form ? <p className="muted">Click Edit on a rule to change it, or New rule to add one.</p> : (
            <form onSubmit={save}>
              <h2>{form.id ? 'Edit rule' : 'New rule'}</h2>
              {captured && <p className="note">Filled in from a captured request. Change what you want to fake, then save.</p>}
              <label>Name
                <input value={form.name} placeholder="Expired login" onChange={(ev) => set({ name: ev.target.value })} />
              </label>
              <div className="fields">
                <label>Method
                  <select value={form.method} onChange={(ev) => set({ method: ev.target.value })}>
                    {METHODS.map((m) => <option key={m}>{m}</option>)}
                  </select>
                </label>
                <label className="grow">URL
                  <input type="url" required value={form.url} placeholder="https://api.example.com/users" onChange={(ev) => set({ url: ev.target.value })} />
                </label>
              </div>
              <p className="muted">Put * at the end to match any address that starts the same way.</p>
              <div className="fields">
                <label className="grow">Status
                  <input type="number" required min={200} max={599} value={form.status || ''} onChange={(ev) => set({ status: Number(ev.target.value) })} />
                </label>
                <label className="grow">Delay (ms)
                  <input type="number" min={0} max={60000} value={form.delay} onChange={(ev) => set({ delay: Number(ev.target.value) })} />
                </label>
              </div>
              <label>Response body
                <textarea rows={10} spellCheck={false} value={form.body} onChange={(ev) => set({ body: ev.target.value })} />
              </label>
              <p className="muted">Sent as JSON or HTML if it looks like one, otherwise as plain text.</p>
              {error && <p role="alert" className="error">{error}</p>}
              <div className="fields">
                <button type="submit" className="action primary">Save rule</button>
                <button type="button" className="action" onClick={() => open()}>Cancel</button>
              </div>
            </form>
          )}
        </section>
      </div>
    </main>
  );
}