import React, { useState } from 'react';
import { TabPanel, Tabs } from './Tabs';
import BugReportPanel from './BugReportPanel';
import DeliveryReportPanel from './DeliveryReportPanel';
import DefectReportPanel from './DefectReportPanel';
import CustomizePanel from './CustomizePanel';

const PANELS = [
    { id: 'bug', label: 'Bug', Panel: BugReportPanel },
    { id: 'delivery', label: 'Sprint or release', Panel: DeliveryReportPanel },
    { id: 'defect', label: 'Defects', Panel: DefectReportPanel },
    { id: 'customize', label: 'Customize', Panel: CustomizePanel },
];

/** The Reports view. Panels stay mounted so switching tabs keeps drafts and results. */
export default function ReportsHub() {
    const [tab, setTab] = useState('bug');
    return (
        <>
            <Tabs idPrefix="report" label="Reports" tabs={PANELS} active={tab} onChange={setTab} className="border-b" />
            {PANELS.map(({ id, Panel }) => (
                <TabPanel key={id} idPrefix="report" id={id} active={tab} className="pt-6"><Panel /></TabPanel>
            ))}
        </>
    );
}
