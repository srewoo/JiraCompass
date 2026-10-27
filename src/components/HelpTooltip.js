import React, { useState } from 'react';

export const HelpTooltip = ({ children, content }) => {
    const [show, setShow] = useState(false);
    
    return (
        <div className="relative inline-block">
            <div 
                onMouseEnter={() => setShow(true)}
                onMouseLeave={() => setShow(false)}
            >
                {children}
            </div>
            {show && (
                <div className="absolute z-50 p-2 bg-gray-800 text-white text-sm rounded shadow-lg top-full mt-2 left-1/2 transform -translate-x-1/2 min-w-max max-w-xs">
                    {content}
                    <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 border-4 border-transparent border-b-gray-800" />
                </div>
            )}
        </div>
    );
};
