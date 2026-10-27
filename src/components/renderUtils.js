

// PRIORITY 2 FIX: Optimized data processing for large datasets
export const optimizeTicketsForRendering = (tickets, limit = 1000) => {
    if (!Array.isArray(tickets)) return [];
    
    // For very large datasets, limit processing to prevent UI freezing
    const workingSet = tickets.length > limit ? tickets.slice(0, limit) : tickets;
    
    // Pre-compute expensive operations
    return workingSet.map(ticket => ({
        ...ticket,
        // Cache formatted dates
        formattedCreated: ticket.created ? new Date(ticket.created).toLocaleDateString() : '',
        // Cache priority colors
        priorityColor: getPriorityColorCached(ticket.priority),
        // Cache status colors  
        statusColor: getStatusColorCached(ticket.status)
    }));
};

// Cache color calculations to avoid repeated computations
export const priorityColorCache = new Map();

export const getPriorityColorCached = (priority) => {
    if (!priority) return '#6b7280';
    if (priorityColorCache.has(priority)) return priorityColorCache.get(priority);
    
    const colors = {
        'Highest': '#ef4444',
        'High': '#f59e0b', 
        'Medium': '#facc15',
        'Low': '#22c55e',
        'Lowest': '#3b82f6'
    };
    const color = colors[priority] || '#6b7280';
    priorityColorCache.set(priority, color);
    return color;
};

export const statusColorCache = new Map();

export const getStatusColorCached = (status) => {
    if (!status) return '#6b7280';
    if (statusColorCache.has(status)) return statusColorCache.get(status);
    
    const colors = {
        'Done': '#22c55e',
        'In Progress': '#3b82f6',
        'To Do': '#6b7280',
        'Blocked': '#ef4444',
        'Review': '#f59e0b'
    };
    const color = colors[status] || '#6b7280';
    statusColorCache.set(status, color);
    return color;
};
