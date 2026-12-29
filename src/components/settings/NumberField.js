import React, { useEffect, useState } from 'react';
import { Field } from '../ui';

/** Number input that saves only valid values, so clearing it to retype never stores a 0. */
export function NumberField({ id, label, hint, value, min, max, step = 1, integer = false, disabled, onSave }) {
    const [text, setText] = useState(String(value));
    useEffect(() => { setText(prev => (Number(prev) === value && prev !== '' ? prev : String(value))); }, [value]);

    const n = Number(text);
    const valid = text.trim() !== '' && n >= min && n <= max && (!integer || Number.isInteger(n));
    const onChange = (e) => {
        const next = e.target.value;
        setText(next);
        const v = Number(next);
        if (next.trim() !== '' && v >= min && v <= max && (!integer || Number.isInteger(v))) onSave(v);
    };
    return (
        <Field id={id} label={label} hint={hint} error={valid || disabled ? '' : `Enter ${integer ? 'a whole number' : 'a number'} from ${min} to ${max}. Not saved.`}>
            <input id={id} type="number" min={min} max={max} step={step} disabled={disabled} className="input tabular-nums" value={text} onChange={onChange} />
        </Field>
    );
}
