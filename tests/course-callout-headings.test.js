import { describe, it, expect } from 'vitest';
import {
  normalizeHtmlContent,
  purgeRandomClassesAndStyles,
  detectCalloutAndHeadingCandidates,
  applyCandidateToCourseJson,
  applyAllCandidatesToCourseJson,
} from '@/lib/course-converter/html-normalizer';
import {
  parseQuizFromHtml,
  isQuizHeading,
} from '@/lib/course-converter/quiz-extractor';
import { segmentLessonWiseHtml } from '@/lib/course-converter/doc-parser';
import { validateCourseJson } from '@/lib/course-converter/validator';

describe('Course Converter Callout Cards & Bold Heading Rules', () => {
  it('converts all 6 callout table types to exact Tailwind cards without <h3> and preserves them on purge', () => {
    const input = `
      <table><tr><td>★</td><td><strong>KEY PRINCIPLE</strong> Three questions decide which rules apply.</td></tr></table>
      <table><tr><td>💡</td><td><strong>WHY IT MATTERS</strong> Line-clearance work leaves little room for error.</td></tr></table>
      <table><tr><td>?</td><td><strong>PAUSE TO CONSIDER</strong> Think about the last tree job you worked.</td></tr></table>
      <table><tr><td>🔥</td><td><strong>HAZARD</strong> Always identify potential hazards before beginning work.</td></tr></table>
      <table><tr><td>🛡</td><td><strong>SAFETY NOTE</strong> Always follow established safety procedures.</td></tr></table>
      <table><tr><td>⚠</td><td><strong>WATCH OUT FOR</strong> Be alert to changing conditions.</td></tr></table>
    `;

    const normalized = normalizeHtmlContent(input, { stripImages: true });
    expect(normalized).not.toContain('<table');
    expect(normalized).not.toContain('<h3>');
    expect(normalized).toContain('data-variant="key-principle"');
    expect(normalized).toContain('KEY PRINCIPLE');
    expect(normalized).toContain('data-variant="why-it-matters"');
    expect(normalized).toContain('WHY IT MATTERS');
    expect(normalized).toContain('data-variant="pause-to-consider"');
    expect(normalized).toContain('PAUSE TO CONSIDER');
    expect(normalized).toContain('data-variant="hazard"');
    expect(normalized).toContain('HAZARD');
    expect(normalized).toContain('data-variant="safety-note"');
    expect(normalized).toContain('SAFETY NOTE');
    expect(normalized).toContain('data-variant="watch-out-for"');
    expect(normalized).toContain('WATCH OUT FOR');
    expect(normalized).toContain('<p class="leading-relaxed">');

    // Purging random classes must preserve these 6 Tailwind callout cards intact
    const purged = purgeRandomClassesAndStyles(normalized, {
      stripImages: true,
    });
    expect(purged).toContain('border-blue-500 bg-blue-50');
    expect(purged).toContain('border-emerald-500 bg-emerald-50');
    expect(purged).toContain('border-purple-500 bg-purple-50');
    expect(purged).toContain('border-rose-500 bg-rose-50');
    expect(purged).toContain('border-slate-400 bg-slate-100');
    expect(purged).toContain('border-amber-500 bg-amber-50');
    expect(purged).toContain('<svg ');
  });

  it('never turns bold text inside <th> into <h3> and converts <th><h3> to <th><p>', () => {
    const input = `
      <table>
        <tr>
          <th><p><strong>Voltage to Ground</strong></p></th>
          <th><h3>Work Distance</h3></th>
        </tr>
        <tr>
          <td><p><strong>50 kV or less</strong></p></td>
          <td>10 ft</td>
        </tr>
      </table>
    `;
    const cleaned = normalizeHtmlContent(input);
    expect(cleaned).not.toContain('<h3>');
    expect(cleaned).toContain(
      '<th><p class="mb-0"><strong>Voltage to Ground</strong></p></th>'
    );
    expect(cleaned).toContain('<th><p class="mb-0">Work Distance</p></th>');
  });

  it('auto-converts 2-5 word bold lines before paragraphs to <h3>, and surfaces longer ones for 1-by-1 / Apply All review', () => {
    const input = `
      <p><strong>Major Hazards Today</strong></p>
      <p>OSHA identifies electrocution and falls as leading causes.</p>
      <p><strong>Important Safety Guidelines For All Line Clearance Crew Members</strong></p>
      <p>Always verify approach distances.</p>
    `;
    const cleaned = normalizeHtmlContent(input);
    expect(cleaned).toContain('<h3>Major Hazards Today</h3>');
    // 9-word bold line stays <p><strong>...</strong></p> for manual/review decision
    expect(cleaned).toContain(
      '<p><strong>Important Safety Guidelines For All Line Clearance Crew Members</strong></p>'
    );

    const mockCourse = {
      course_title: 'Test Course',
      modules: [
        {
          name: 'Module 1',
          lessons: [
            {
              name: 'Lesson 1',
              topics: [
                {
                  id: 't1',
                  name: 'Hazards',
                  leftDiv: { editorHtml: `<div>${cleaned}</div>` },
                },
              ],
            },
          ],
        },
      ],
    };

    const candidates = detectCalloutAndHeadingCandidates(mockCourse);
    expect(candidates.length).toBe(1);
    expect(candidates[0].type).toBe('bold-heading');

    const afterOne = applyCandidateToCourseJson(mockCourse, candidates[0]);
    expect(
      afterOne.modules[0].lessons[0].topics[0].leftDiv.editorHtml
    ).toContain(
      '<h3>Important Safety Guidelines For All Line Clearance Crew Members</h3>'
    );

    const afterAll = applyAllCandidatesToCourseJson(mockCourse, candidates);
    expect(
      afterAll.modules[0].lessons[0].topics[0].leftDiv.editorHtml
    ).toContain(
      '<h3>Important Safety Guidelines For All Line Clearance Crew Members</h3>'
    );
  });

  it('never turns numbered instructional tables into 0-option quiz questions', () => {
    const tableHtml = `
      <h3>Steps of a Pre-Job Assessment</h3>
      <table class="table table-m table-bordered table-yellow">
        <tr><th><p>Step</p></th><th><p>What to Do</p></th></tr>
        <tr><td><p><strong>1. Review the work order</strong></p></td><td><p>Confirm the location, the scope of work, the line voltages.</p></td></tr>
        <tr><td><p><strong>2. Walk the site</strong></p></td><td><p>Look at the tree from all sides and from a distance.</p></td></tr>
        <tr><td><p><strong>3. Assess the tree</strong></p></td><td><p>Check the crown, trunk, root zone, and branch unions.</p></td></tr>
      </table>
    `;
    const questions = parseQuizFromHtml(tableHtml, 'q');
    expect(questions).toEqual([]);
  });

  it('includes actionable guide and affectedItems on failed validation checks', () => {
    const course = {
      course_id: 'c1',
      course_title: 'Test',
      total_modules: 1,
      total_topics: 1,
      total_duration_seconds: 90,
      duration: { slides_seconds: 30, total_seconds: 90 },
      modules: [
        {
          module_id: 'm1',
          module_title: 'Mod 1',
          lessons: [
            {
              lesson_id: 'l1',
              lesson_title: 'Lesson 1',
              topics: [
                {
                  id: 't1',
                  name: 'Slide 1',
                  headingContent: 'Slide 1',
                  allocated_duration_seconds: 30,
                  leftDiv: { editorHtml: '<div><p>Hello</p></div>' },
                },
              ],
              knowledge_check: [
                {
                  question_id: 'q1',
                  question: 'Broken question without options',
                  options: [],
                  correct_answer: 'A',
                },
              ],
            },
          ],
        },
      ],
    };
    const val = validateCourseJson(course);
    const kcCheck = val.checks.find(
      (c) => c.id === 'CHECK_9_QUIZ_COMPLETENESS'
    );
    expect(kcCheck.passed).toBe(false);
    expect(kcCheck.guide).toBeTruthy();
    expect(kcCheck.affectedItems?.length).toBe(1);
    expect(kcCheck.affectedItems[0].type).toBe('question');
  });

  it('never drops slide content when body paragraphs contain the word "assessment"', () => {
    expect(
      isQuizHeading(
        'The purpose of the assessment is to change the plan when needed. Common changes include:'
      )
    ).toBe(false);
    expect(isQuizHeading('Pre-Job Hazard Assessment')).toBe(false);
    expect(isQuizHeading('Lesson Quiz')).toBe(true);
    expect(isQuizHeading('Knowledge Check')).toBe(true);

    const html = `
      <h1>Using the Findings</h1>
      <p>The purpose of the assessment is to change the plan when needed. Common changes include:</p>
      <ul><li>Using an aerial lift instead of climbing a weak tree</li></ul>
      <table><tr><td>?</td><td>PAUSE TO CONSIDER What do you do before anyone climbs?</td></tr></table>
      <h1>Summary</h1>
      <p>A pre-job hazard assessment reviews the work order, the tree, the lines, the site, and the weather.</p>
      <h1>The Emergency Plan</h1>
      <p>Every job needs an emergency plan, set up during the assessment and shared in the briefing:</p>
      <ul><li>Who is trained in first aid and CPR</li></ul>
    `;

    const parsed = segmentLessonWiseHtml(html, {
      lessonTitle: 'Lesson 8: Pre-Job Hazard Assessment',
    });

    expect(parsed.topics.length).toBe(3);
    expect(parsed.topics[0].name).toBe('Using the Findings');
    expect(parsed.topics[0].leftDiv.editorHtml).toContain(
      'The purpose of the assessment is to change the plan when needed.'
    );
    expect(parsed.topics[0].leftDiv.editorHtml).toContain('PAUSE TO CONSIDER');

    expect(parsed.topics[1].name).toBe('Summary');
    expect(parsed.topics[1].leftDiv.editorHtml).toContain(
      'A pre-job hazard assessment reviews the work order'
    );

    expect(parsed.topics[2].name).toBe('The Emergency Plan');
    expect(parsed.topics[2].leftDiv.editorHtml).toContain(
      'Every job needs an emergency plan'
    );
    expect(parsed.knowledge_check.length).toBe(0);
  });
});
