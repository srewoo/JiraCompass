import React, { useEffect, useRef, useState } from 'react';
import { loadSettings, saveSetting } from '../reports/service';
import { GATE_THRESHOLDS } from '../reports/metrics.js';
import { Button, Field, Section } from './ui';
import { ErrorBox } from './reportUi';

const INSTRUCTION_FIELDS = [
    { key: 'bug', label: 'Bug reports', placeholder: 'Always include browser and build number. Use label "qa-found".' },
    { key: 'sprint', label: 'Sprint summaries', placeholder: 'Audience is the CPO; call out customer-facing changes first.' },
    { key: 'release', label: 'Release summaries', placeholder: 'Flag anything touching payments as a release risk.' },
    { key: 'defect', label: 'Defect analysis', placeholder: 'Map themes to our test layers: unit, contract, e2e.' },
];

export default function CustomizePanel() {
    const [values, setValues] = useState({});
    const [threshold, setThreshold] = useState('critical');
    const [saved, setSaved] = useState(false);
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const timer = useRef(null);

    useEffect(() => {
        loadSettings().then(s => { setValues(s.instructions); setThreshold(s.gateThreshold); }).catch(e => setError(e.message));
        return () => clearTimeout(timer.current);
    }, []);

    const save = async () => {
        setSaving(true); setError('');
        try {
            await saveSetting('reportInstructions', values);
            await saveSetting('releaseGateThreshold', threshold);
            setSaved(true);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => setSaved(false), 2500);
        } catch (e) {
            setError(`Save failed: ${e.message}`);
        } finally {
            setSaving(false);
        }
    };

    return (
        <Section id="customize-heading" title="Team instructions" note="Added to the AI prompt for each report. Numbers are always computed from Jira and are not affected.">
            <div className="space-y-4 max-w-prose">
                {INSTRUCTION_FIELDS.map(f => (
                    <Field key={f.key} id={`ins-${f.key}`} label={f.label}>
                        <textarea id={`ins-${f.key}`} rows={2} maxLength={1000} className="input" placeholder={f.placeholder}
                            value={values[f.key] || ''} onChange={e => setValues(v => ({ ...v, [f.key]: e.target.value }))} />
                    </Field>
                ))}
                <Field id="gate-threshold" label="Release gate is NO-GO when an open bug is">
                    <select id="gate-threshold" className="input" value={threshold} onChange={e => setThreshold(e.target.value)}>
                        {Object.entries(GATE_THRESHOLDS).map(([id, t]) => <option key={id} value={id}>{t.label}</option>)}
                    </select>
                </Field>
                <div className="flex items-center gap-3">
                    <Button variant="primary" busy={saving} onClick={save}>Save</Button>
                    <span role="status" className="text-ok">{saved ? 'Saved' : ''}</span>
                </div>
                <ErrorBox error={error} />
            </div>
        </Section>
    );
}
