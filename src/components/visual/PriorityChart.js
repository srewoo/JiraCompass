import React from 'react';
import { Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';

// Pie chart of tickets by priority.
export const PriorityChart = ({ priorityData }) => (
    <div className="bg-white p-4 rounded-xl shadow-md">
        <h3 className="font-semibold mb-4 flex items-center gap-2">
            <div className="w-3 h-3 bg-gradient-to-r from-emerald-400 to-teal-500 rounded-full"></div>
            Priority Breakdown
        </h3>
        <ResponsiveContainer width="100%" height={300}>
            <PieChart>
                <Pie 
                    data={priorityData} 
                    dataKey="value" 
                    nameKey="name" 
                    cx="50%" 
                    cy="45%" 
                    outerRadius={85}
                    innerRadius={35}
                    paddingAngle={2}
                    label={({name, value, percent}) => 
                        `${name}: ${value} (${(percent * 100).toFixed(0)}%)`
                    }
                    labelLine={false}
                >
                    {priorityData.map((entry, index) => (
                        <Cell 
                            key={`cell-${index}`} 
                            fill={entry.color}
                            stroke="white"
                            strokeWidth={2}
                        />
                    ))}
                </Pie>
                <Tooltip 
                    contentStyle={{ 
                        backgroundColor: 'white', 
                        border: '1px solid #e5e7eb', 
                        borderRadius: '8px',
                        fontSize: '13px',
                        fontWeight: '500',
                        boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)'
                    }}
                    formatter={(value, name) => [`${value} ticket${value !== 1 ? 's' : ''}`, name]}
                />
                <Legend 
                    verticalAlign="bottom" 
                    height={36}
                    iconType="circle"
                    wrapperStyle={{
                        fontSize: '12px',
                        fontWeight: '500'
                    }}
                />
            </PieChart>
        </ResponsiveContainer>
    </div>
);
