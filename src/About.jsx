import React from 'react'
import copy from '../about.md?raw'

// The shared page header supplies the title. Each remaining block is a paragraph or a link.
const blocks = copy
  .trim()
  .replace(/^# About\s*/, '')
  .split(/\r?\n\s*\r?\n/)

export default function About() {
  return (
    <section className="about-card">
      <div className="about">
        {blocks.map((block, index) => {
          const link = block.match(/^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/)
          return link ? (
            <a key={index} className="primary" href={link[2]} target="_blank" rel="noopener noreferrer">
              {link[1]}
            </a>
          ) : (
            <p key={index}>{block}</p>
          )
        })}
      </div>
    </section>
  )
}
