// "Generate Insights" on the Visual Reports tab: prompt for 3-4 team recommendations, and parsing of the reply.

export function buildInsightsPrompt(tickets, priorityData) {
    const ticketSummaries = tickets.map(t => {
        const parts = [
            `ID: ${t.id}`,
            `Priority: ${t.priority}`,
            `Status: ${t.status}`,
            `Type: ${t.type || 'N/A'}`,
            `Summary: ${t.summary}`,
            t.rca ? `RCA: ${t.rca}` : null,
            t.impact ? `Impact: ${t.impact}` : null,
            t.assignee ? `Assignee: ${t.assignee}` : null
        ].filter(Boolean);
        return parts.join(' | ');
    }).join('\n');
    const prompt = `You are a senior engineering manager with 10+ years of experience analyzing Jira tickets to provide actionable insights for team improvement. Based on the ticket data below, generate 3-4 specific, actionable recommendations that will have measurable business impact.

CONTEXT ANALYSIS:
- Total tickets analyzed: ${tickets.length}
- Priority distribution: ${priorityData.map(p => `${p.name}: ${p.value}`).join(', ')}
- Status breakdown: ${Object.entries(tickets.reduce((acc, t) => { acc[t.status] = (acc[t.status] || 0) + 1; return acc; }, {})).map(([status, count]) => `${status}: ${count}`).join(', ')}
- Common patterns: Look for recurring issues, customer impact areas, and technical debt indicators

REQUIREMENTS:
- Each recommendation must include WHAT to do, WHY it matters, and HOW to measure success
- Focus on high-impact, low-effort improvements first
- Include specific metrics and timeframes where possible
- Address root causes, not just symptoms
- Consider team velocity, customer impact, and technical debt reduction

ANALYSIS FRAMEWORK:
1. Pattern Recognition: Identify recurring issues across tickets
2. Business Impact: Assess customer-facing vs internal issues  
3. Resource Optimization: Suggest ways to reduce manual effort
4. Quality Improvement: Focus on preventing similar issues
5. Team Efficiency: Recommend process improvements

FORMAT: Return each recommendation as a single block with these exact lines:
"🎯 [PRIORITY]: [ACTION VERB] [SPECIFIC RECOMMENDATION]
📊 Impact: [Business/Team benefit]
📈 Success Metric: [How to measure improvement]
⏱️ Timeline: [Expected implementation time]"

IMPORTANT: Each recommendation must be exactly 4 lines as shown above, with no additional text between recommendations.

EXAMPLES OF ENHANCED RECOMMENDATIONS:
🎯 HIGH: Implement mandatory bug triage template requiring severity assessment, customer impact count, and reproduction steps
📊 Impact: Reduces average bug resolution time by 30% and improves customer satisfaction
📈 Success Metric: Track mean time to resolution (MTTR) and customer escalation rate
⏱️ Timeline: 2 weeks to implement, 1 month to see results

🎯 MEDIUM: Establish weekly technical debt review sessions focusing on tickets with "legacy code" or "refactor" labels
📊 Impact: Prevents accumulation of technical debt and improves code maintainability
📈 Success Metric: Reduce tech debt tickets by 25% and decrease feature development time
⏱️ Timeline: Start next sprint, quarterly reviews

Ticket Data:
${ticketSummaries}`;
    return prompt;
}

/** Groups the reply into one string per recommendation (a 🎯 line plus its Impact/Metric/Timeline lines). */
export function parseRecommendations(text) {
    const lines = text.split('\n').map(s => s.trim()).filter(s => s.length > 0);
    const recommendations = [];
    let currentRecommendation = [];

    for (let line of lines) {
        // Check if this line starts a new recommendation (🎯 or starts with priority)
        if (line.startsWith('🎯') || line.match(/^(HIGH|MEDIUM|LOW):/)) {
            // If we have a current recommendation, save it
            if (currentRecommendation.length > 0) {
                recommendations.push(currentRecommendation.join('\n'));
            }
            // Start new recommendation
            currentRecommendation = [line];
        } else if (line.startsWith('📊') || line.startsWith('📈') || line.startsWith('⏱️') || 
                   line.startsWith('Impact:') || line.startsWith('Success Metric:') || line.startsWith('Timeline:')) {
            // Add to current recommendation
            currentRecommendation.push(line);
        } else if (line.length > 10) {
            // If it's a substantial line that doesn't fit the pattern, treat as new recommendation
            if (currentRecommendation.length > 0) {
                recommendations.push(currentRecommendation.join('\n'));
            }
            currentRecommendation = [line];
        }
    }

    // Don't forget the last recommendation
    if (currentRecommendation.length > 0) {
        recommendations.push(currentRecommendation.join('\n'));
    }

    return recommendations.filter(r => r.trim().length > 0);
}

const EMOJI = /[\p{Extended_Pictographic}\uFE0F]/gu;

/**
 * One recommendation string -> { priority, action, details: [{ label, text }] } for display.
 * The emoji markers exist so the reply can be parsed; the UI shows plain labels instead.
 */
export function splitRecommendation(text) {
    const [first = '', ...rest] = text.split('\n').map(l => l.replace(EMOJI, '').trim()).filter(Boolean);
    const lead = first.replace(/^(\d+\.|-+)\s*/, '').match(/^\[?(HIGH|MEDIUM|LOW)\]?:\s*(.*)$/i);
    return {
        priority: lead ? lead[1][0].toUpperCase() + lead[1].slice(1).toLowerCase() : null,
        action: lead ? lead[2] : first.replace(/^(\d+\.|-+)\s*/, ''),
        details: rest.map((line) => {
            const m = line.match(/^([A-Z][\w ]{2,24}):\s*(.+)$/);
            return m ? { label: m[1], text: m[2] } : { label: '', text: line };
        }),
    };
}
