import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import {
  convertScormToCourseJson,
  convertDocumentToCourseJson,
  parseImsManifest,
  validateCourseJson,
  buildLessonImagesZip,
} from '../src/lib/course-converter/index.js';

async function buildSampleScormZip({ nestedPrefix = '' } = {}) {
  const zip = new JSZip();

  const manifestXml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="com.hazwoper.scorm12" version="1.2"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="org_1">
    <organization identifier="org_1">
      <title>HAZWOPER PPE Safety</title>
      <item identifier="mod_intro" isvisible="true">
        <title>HAZWOPER PPE Safety</title>
        <item identifier="les_intro" identifierref="res_intro" isvisible="true">
          <title>Introduction</title>
        </item>
      </item>
      <item identifier="mod_1" isvisible="true">
        <title>Module 1: Personal Protective Equipment</title>
        <item identifier="les_1_1" identifierref="res_1_1" isvisible="true">
          <title>Levels of Protection</title>
        </item>
        <item identifier="les_1_1_quiz" identifierref="res_1_1_quiz" isvisible="true">
          <title>Lesson 1: Quiz</title>
        </item>
      </item>
      <item identifier="item_final_exam" identifierref="res_final_exam" isvisible="true">
        <title>Final Exam</title>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="res_intro" type="webcontent" adlcp:scormtype="sco" href="content/intro.html">
      <file href="content/intro.html"/>
    </resource>
    <resource identifier="res_1_1" type="webcontent" adlcp:scormtype="sco" href="content/levels.html">
      <file href="content/levels.html"/>
    </resource>
    <resource identifier="res_1_1_quiz" type="webcontent" adlcp:scormtype="sco" href="content/quiz1.html">
      <file href="content/quiz1.html"/>
    </resource>
    <resource identifier="res_final_exam" type="webcontent" adlcp:scormtype="sco" href="content/final_exam.html">
      <file href="content/final_exam.html"/>
    </resource>
  </resources>
</manifest>`;

  zip.file(`${nestedPrefix}imsmanifest.xml`, manifestXml);

  zip.file(
    `${nestedPrefix}content/intro.html`,
    `<!DOCTYPE html><html><head><title>Introduction</title></head><body>
      <h3>Course Overview</h3>
      <p>Welcome to HAZWOPER PPE Safety training. This course covers Level A through Level D protection.</p>
    </body></html>`
  );

  zip.file(
    `${nestedPrefix}content/levels.html`,
    `<!DOCTYPE html><html><head><title>Levels of Protection</title></head><body>
      <h2>EPA Protection Levels</h2>
      <p>OSHA and EPA define four levels of personal protective equipment for hazardous waste operations.</p>
      <h2>Level A Protection</h2>
      <p>Level A provides the highest level of respiratory, skin, and eye protection using a totally encapsulating suit.</p>
    </body></html>`
  );

  zip.file(
    `${nestedPrefix}content/quiz1.html`,
    `<!DOCTYPE html><html><head><title>Lesson 1 Quiz</title></head><body>
      <p>1. Which PPE level provides the highest skin and respiratory protection?</p>
      <p>A) Level A (correct)</p>
      <p>B) Level B</p>
      <p>C) Level C</p>
      <p>D) Level D</p>
      <p>Rationale: Level A uses a totally encapsulating chemical-protective suit with SCBA.</p>
    </body></html>`
  );

  zip.file(
    `${nestedPrefix}content/final_exam.html`,
    `<!DOCTYPE html><html><head><title>Final Exam</title></head><body>
      <p>1. Level D is primarily a standard work uniform with minimal chemical protection.</p>
      <p>A) True (correct)</p>
      <p>B) False</p>
    </body></html>`
  );

  return await zip.generateAsync({ type: 'nodebuffer' });
}

describe('SCORM 1.2 Package Converter', () => {
  it('parses imsmanifest.xml hierarchy and course title accurately', () => {
    const xml = `<?xml version="1.0"?>
    <manifest identifier="m1">
      <organizations default="org1">
        <organization identifier="org1">
          <title>Lockout Tagout</title>
          <item identifier="i1" identifierref="r1"><title>Lesson 1</title></item>
        </organization>
      </organizations>
      <resources>
        <resource identifier="r1" href="index.html" />
      </resources>
    </manifest>`;

    const parsed = parseImsManifest(xml);
    expect(parsed.courseTitle).toBe('Lockout Tagout');
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0].title).toBe('Lesson 1');
    expect(parsed.items[0].resource?.href).toBe('index.html');
  });

  it('converts a multi-module SCORM 1.2 .zip into 100% valid LMS Course JSON', async () => {
    const buffer = await buildSampleScormZip();
    const { courseJson, validation } = await convertDocumentToCourseJson(
      buffer,
      {
        fileName: 'hazwoper_ppe.zip',
        includeQuizzes: true,
        stripImages: true,
      }
    );

    expect(validation.isValid).toBe(true);
    expect(courseJson.course_title).toBe('HAZWOPER PPE Safety');
    expect(courseJson.total_modules).toBe(2);
    expect(courseJson.modules[0].module_title).toBe('HAZWOPER PPE Safety');
    expect(courseJson.modules[0].lessons[0].lesson_title).toBe('Introduction');
    expect(courseJson.modules[1].module_title).toMatch(/^Module 1:/);
    expect(courseJson.modules[1].lessons[0].lesson_title).toMatch(/^Lesson 1:/);
    expect(
      courseJson.modules[1].lessons[0].topics.length
    ).toBeGreaterThanOrEqual(2);
    expect(courseJson.modules[1].lessons[0].knowledge_check).toHaveLength(1);
    expect(
      courseJson.modules[1].lessons[0].knowledge_check[0].correct_answer
    ).toBe('A');
    expect(courseJson.final_exam).toBeTruthy();
    expect(courseJson.final_exam.questions).toHaveLength(1);
    expect(courseJson.total_duration_seconds).toBeGreaterThan(0);

    const recheck = validateCourseJson(courseJson);
    expect(recheck.isValid).toBe(true);
  });

  it('resolves nested imsmanifest.xml inside a subfolder in the ZIP', async () => {
    const buffer = await buildSampleScormZip({ nestedPrefix: 'scorm_pkg/' });
    const { courseJson, validation } = await convertScormToCourseJson(buffer, {
      fileName: 'nested.zip',
    });

    expect(validation.isValid).toBe(true);
    expect(courseJson.course_title).toBe('HAZWOPER PPE Safety');
    expect(courseJson.total_topics).toBeGreaterThan(2);
  });

  it('honors includeQuizzes: false by omitting quizzes and final exam', async () => {
    const buffer = await buildSampleScormZip();
    const { courseJson, validation } = await convertScormToCourseJson(buffer, {
      fileName: 'hazwoper_ppe.zip',
      includeQuizzes: false,
    });

    expect(validation.isValid).toBe(true);
    expect(courseJson.final_exam).toBeUndefined();
    for (const mod of courseJson.modules) {
      for (const les of mod.lessons) {
        expect(les.knowledge_check).toEqual([]);
        expect(les.has_assessment_after).toBe(false);
      }
    }
  });

  it('throws a clear error when imsmanifest.xml is missing', async () => {
    const zip = new JSZip();
    zip.file('index.html', '<html><body>Hello</body></html>');
    const buffer = await zip.generateAsync({ type: 'nodebuffer' });

    await expect(
      convertScormToCourseJson(buffer, { fileName: 'not_scorm.zip' })
    ).rejects.toThrow(/imsmanifest\.xml/i);
  });

  it('extracts all modules, slides, transcripts, and quizzes from a Single-SCO JS-driven SCORM 1.2 package', async () => {
    const zip = new JSZip();
    zip.file(
      'imsmanifest.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
      <manifest identifier="acupuncture_scorm12">
        <organizations default="org1">
          <organization identifier="org1">
            <title>Acupuncturist Training</title>
            <item identifier="sco_1" identifierref="res_1" isvisible="true">
              <title>Acupuncturist Training</title>
            </item>
          </organization>
        </organizations>
        <resources>
          <resource identifier="res_1" type="webcontent" href="index.html">
            <file href="index.html"/>
            <file href="assets/app.js"/>
          </resource>
        </resources>
      </manifest>`
    );

    zip.file(
      'index.html',
      `<!DOCTYPE html><html><head><title>Acupuncturist Training</title></head><body><div id="root"></div><script src="assets/app.js"></script></body></html>`
    );

    // Minified JS bundle with unquoted keys, !0 booleans, slides, transcript, and knowledge check
    zip.file(
      'assets/app.js',
      `const e=123;const courseData={title:"Acupuncturist Training",modules:[
        {id:"m1",title:"1. Introduction to the Acupuncturist Role",slides:[
          {title:"Learning objectives",content:"<p>Understand the clinical scope of an acupuncturist.</p>",transcript:"Welcome to module 1.",duration:35},
          {title:"What does an acupuncturist do?",content:"<p>An acupuncturist works with patients to assess their concerns and provide acupuncture.</p>",transcript:"The role combines clinical assessment and patient communication.",duration:45},
          {title:"Knowledge check",type:"quiz",questions:[
            {question:"What is the primary focus of an acupuncturist?",options:["Patient assessment and acupuncture","Prescribing surgery","Dental cleaning","Radiology"],correctIndex:0,explanation:"Acupuncturists assess concerns and provide acupuncture within scope."}
          ]}
        ]},
        {id:"m2",title:"2. A Day on the Job",slides:[
          {title:"Morning Clinic Prep",content:"<p>Review patient charts and sterilize treatment rooms.</p>"},
          {title:"Patient Consultation",content:"<p>Conduct intake interviews and review treatment plans.</p>"}
        ]},
        {id:"m3",title:"3. Essential Acupuncturist Vocabulary",slides:[
          {title:"Meridians and Qi",content:"<p>Core traditional Chinese medicine terminology.</p>"}
        ]}
      ]};console.log(e);`
    );

    const buffer = await zip.generateAsync({ type: 'nodebuffer' });
    const { courseJson, validation } = await convertScormToCourseJson(buffer, {
      fileName: 'acupuncturist_training.zip',
    });

    expect(validation.isValid).toBe(true);
    expect(courseJson.course_title).toBe('Acupuncturist Training');
    expect(courseJson.total_modules).toBe(1);
    expect(courseJson.modules[0].module_title).toBe('Acupuncturist Training');
    expect(courseJson.modules[0].lessons).toHaveLength(3);
    expect(courseJson.modules[0].lessons[0].lesson_title).toMatch(/^Lesson 1:/);
    expect(courseJson.modules[0].lessons[1].lesson_title).toMatch(/^Lesson 2:/);
    expect(courseJson.modules[0].lessons[2].lesson_title).toMatch(/^Lesson 3:/);
    expect(courseJson.total_topics).toBeGreaterThanOrEqual(5);
    expect(courseJson.modules[0].lessons[0].knowledge_check).toHaveLength(1);
    expect(
      courseJson.modules[0].lessons[0].knowledge_check[0].correct_answer
    ).toBe('A');
  });

  it('preserves Tailwind left/right image layouts without duplicate slide title and exports lesson-wise image folders', async () => {
    const zip = new JSZip();
    zip.file(
      'imsmanifest.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
      <manifest identifier="scorm_imgs">
        <organizations default="org1">
          <organization identifier="org1">
            <title>Acupuncturist Training</title>
            <item identifier="sco_1" identifierref="res_1" isvisible="true">
              <title>Acupuncturist Training</title>
            </item>
          </organization>
        </organizations>
        <resources>
          <resource identifier="res_1" type="webcontent" href="index.html">
            <file href="index.html"/>
          </resource>
        </resources>
      </manifest>`
    );
    zip.file(
      'index.html',
      '<html><body><div id="root"></div><script src="app.js"></script></body></html>'
    );
    zip.file('assets/recap.jpg', new Uint8Array([1, 2, 3, 4]));
    zip.file('assets/scope.png', new Uint8Array([5, 6, 7, 8]));
    zip.file(
      'app.js',
      `const data = {
        title: "Acupuncturist Training",
        modules: [
          {
            title: "1. Introduction to the Acupuncturist Role",
            slides: [
              {
                title: "Recap and Next Steps",
                html: "<h2>Recap and Next Steps</h2><ul><li>Use course concepts together.</li><li>Seek qualified guidance.</li></ul>",
                image: "assets/recap.jpg",
                imagePosition: "right"
              },
              {
                title: "Work within scope",
                html: "<p>Stay within training and local requirements.</p>",
                image: "assets/scope.png",
                imagePosition: "left"
              },
              {
                title: "Terms for the First Visit",
                content: "- Intake: gathering information from a patient\n- Chief concern: the patient's main reason for seeking care\n- Health history: relevant past and current health information\n- Assessment: interpreting information to guide care",
                image: "assets/scope.png",
                imagePosition: "left"
              },
              {
                title: "Recognize the Limits of a Course",
                content: "Course learning: Builds a foundation for discussion and practice.\nReadiness to practice: Depends on verified requirements and supervised skill development.",
                image: "assets/scope.png",
                imagePosition: "left"
              },
              {
                title: "Your Career Launch Recap",
                content: "Choose your intended work location.\nVerify current requirements with the relevant authority.\nCompare training and work options.\nSet milestones and revisit your plan.",
                image: "assets/recap.jpg",
                imagePosition: "right"
              },
              {
                title: "During a first visit, a patient mentions a health concern the beginner does not understand. What is the best next step?",
                options: [
                  "Pause, clarify the concern, and consult a supervisor.",
                  "Proceed without discussing the concern.",
                  "Tell the patient the concern is irrelevant.",
                  "Guess the meaning and choose a treatment alone."
                ],
                correctIndex: 0
              }
            ]
          }
        ]
      };`
    );

    const buffer = await zip.generateAsync({ type: 'nodebuffer' });
    const { courseJson, validation, extractedImages } =
      await convertScormToCourseJson(buffer, {
        fileName: 'acupuncture_with_images.zip',
      });

    expect(validation.isValid).toBe(true);
    expect(extractedImages).toHaveLength(5);
    expect(extractedImages[0].fileName).toBe('Recap and Next Steps.jpg');
    expect(extractedImages[1].fileName).toBe('Work within scope.png');
    expect(extractedImages[2].fileName).toBe('Terms for the First Visit.png');

    // Check Tailwind layout & NO duplicate slide title in body HTML
    const topics = courseJson.modules[0].lessons[0].topics;
    const recapTopic = topics.find((t) => t.name === 'Recap and Next Steps');
    expect(recapTopic).toBeTruthy();
    expect(recapTopic.leftDiv.editorHtml).toContain(
      'grid-cols-1 lg:grid-cols-12'
    );
    expect(recapTopic.leftDiv.editorHtml).toContain('<svg');
    expect(recapTopic.leftDiv.editorHtml).not.toContain(
      '<h2>Recap and Next Steps</h2>'
    );
    expect(recapTopic.leftDiv.editorHtml).not.toContain('class="w-75"');

    // Check newline-separated "- Term: description" list is converted into structured <ul><li>
    const termsTopic = topics.find(
      (t) => t.name === 'Terms for the First Visit'
    );
    expect(termsTopic).toBeTruthy();
    expect(termsTopic.leftDiv.editorHtml).toContain('<ul');
    expect(termsTopic.leftDiv.editorHtml).toContain('Intake');
    expect(termsTopic.leftDiv.editorHtml).toContain(
      'gathering information from a patient'
    );
    expect(termsTopic.leftDiv.editorHtml).not.toContain('- Intake:');

    // Check 2-card comparison layout
    const limitsTopic = topics.find(
      (t) => t.name === 'Recognize the Limits of a Course'
    );
    expect(limitsTopic).toBeTruthy();
    expect(limitsTopic.leftDiv.editorHtml).toContain(
      'grid-cols-1 sm:grid-cols-2'
    );
    expect(limitsTopic.leftDiv.editorHtml).toContain('Course learning');

    // Check Career Launch Recap plain lines became SVG checkmark list
    const careerRecap = topics.find(
      (t) => t.name === 'Your Career Launch Recap'
    );
    expect(careerRecap).toBeTruthy();
    expect(careerRecap.leftDiv.editorHtml).toContain('<ul');
    expect(careerRecap.leftDiv.editorHtml).toContain('<svg');

    // Check direct-options slide is NEVER skipped from topics AND is extracted to knowledge_check
    const quizTopic = topics.find((t) =>
      t.name.includes('During a first visit')
    );
    expect(quizTopic).toBeTruthy();
    expect(quizTopic.leftDiv.editorHtml).toContain(
      'Pause, clarify the concern, and consult a supervisor.'
    );
    expect(courseJson.modules[0].lessons[0].knowledge_check).toHaveLength(1);
    expect(
      courseJson.modules[0].lessons[0].knowledge_check[0].correct_answer
    ).toBe('A');

    // Check <Course Name>/<Lesson Folder>/<Slide Title>.<ext> ZIP export
    const allZipBytes = await buildLessonImagesZip(extractedImages, {
      courseTitle: courseJson.course_title,
    });
    const outZip = await JSZip.loadAsync(allZipBytes);
    const paths = Object.keys(outZip.files).filter((p) => !outZip.files[p].dir);
    expect(paths).toContain(
      'Acupuncturist Training/Lesson 1 Introduction to the Acupuncturist Role/Recap and Next Steps.jpg'
    );
    expect(paths).toContain(
      'Acupuncturist Training/Lesson 1 Introduction to the Acupuncturist Role/Work within scope.png'
    );

    // Check single lesson chunk ZIP export
    const chunkBytes = await buildLessonImagesZip(extractedImages, {
      lessonId: extractedImages[0].lessonId,
    });
    const chunkZip = await JSZip.loadAsync(chunkBytes);
    const chunkPaths = Object.keys(chunkZip.files).filter(
      (p) => !chunkZip.files[p].dir
    );
    expect(chunkPaths).toEqual([
      'Lesson 1 Introduction to the Acupuncturist Role/Recap and Next Steps.jpg',
      'Lesson 1 Introduction to the Acupuncturist Role/Work within scope.png',
      'Lesson 1 Introduction to the Acupuncturist Role/Terms for the First Visit.png',
      'Lesson 1 Introduction to the Acupuncturist Role/Recognize the Limits of a Course.png',
      'Lesson 1 Introduction to the Acupuncturist Role/Your Career Launch Recap.jpg',
    ]);
  });
});
