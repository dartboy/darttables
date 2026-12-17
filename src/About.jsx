import React from 'react'
import { ClipboardList, FileDown, Workflow, ArrowRight } from 'lucide-react'
import copy from '../about.md?raw'

// The shared page header supplies the title. Each remaining block is a paragraph or a link.
const blocks = copy
  .trim()
  .replace(/^# About\s*/, '')
  .split(/\r?\n\s*\r?\n/)

export default function About({ go }) {
  return (
    <div className="about-page">
      <section className="about-tips" aria-labelledby="tips-title">
        <h2 id="tips-title">Tips</h2>
        <div>
          <FileDown size={36} aria-hidden="true" />
          <div>
            <h3>Drop a CSV</h3>
            Drag a CSV anywhere in the app to open it in the viewer.
          </div>
        </div>
        <div>
          <ClipboardList size={36} aria-hidden="true" />
          <div>
            <h3>Paste a table</h3>
            Copy cells from a spreadsheet and paste outside a text field to see them in Scratchpad.
          </div>
        </div>
        <div>
          <Workflow size={36} aria-hidden="true" />
          <div>
            <h3>Automate a task</h3>
            Give an AI agent the workflow guide and ask it to build a custom workflow for you.
            <button onClick={() => go('Custom Workflows')}>
              Explore Custom Workflows <ArrowRight size={17} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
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
    </div>
  )
}
