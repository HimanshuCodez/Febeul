import React from 'react';
import { motion as Motion } from 'framer-motion';
import PolicyImage from './PolicyImage.jsx';

const Section = ({ title, content, index }) => {
    const variants = {
      hidden: { opacity: 0, y: 20 },
      visible: { opacity: 1, y: 0, transition: { duration: 0.5, delay: index * 0.1 } },
    };
  
    return (
      <Motion.div variants={variants} className="mb-8">
        <h2 className="text-2xl font-bold text-[#f68a8b] mb-4">{title}</h2>
        <div className="space-y-4">
          {content && content.map((item, idx) => {
            switch (item.type) {
              case 'image':
                return <PolicyImage key={idx} item={item} />;
              case 'paragraph':
                return <p key={idx} className="text-gray-700 leading-relaxed">{item.text}</p>;
              case 'list':
                return (
                  <ul key={idx} className="list-disc list-inside space-y-2 text-gray-700 pl-4">
                    {item.items ? (
                      item.items.map((li, i) => <li key={i}>{li}</li>)
                    ) : (
                      <li>{item.text}</li>
                    )}
                  </ul>
                );
              case 'subheading':
                return <h3 key={idx} className="text-xl font-semibold text-gray-800 mt-6">{item.text}</h3>
              default:
                return null;
            }
          })}
        </div>
      </Motion.div>
    );
};

export default Section;
