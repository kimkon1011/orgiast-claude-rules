import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SEO_SKILLS, CATEGORIES, generateSkillContent } from './x0085-seo-team-skill.mjs';

describe('X-0085 SEO Team 52 Skills', () => {
  it('should have exactly 52 skills', () => {
    const count = Object.keys(SEO_SKILLS).length;
    assert.equal(count, 52, `Expected 52 skills, got ${count}`);
  });

  it('should have skills in all 7 categories', () => {
    const cats = new Set(Object.values(SEO_SKILLS).map(s => s.category));
    assert.equal(cats.size, 7);
    for (const cat of ['on-page', 'technical', 'strategy', 'local', 'links', 'analytics', 'llmo']) {
      assert.ok(cats.has(cat), `Missing category: ${cat}`);
    }
  });

  it('should have unique order numbers 1-52', () => {
    const orders = Object.values(SEO_SKILLS).map(s => s.order).sort((a, b) => a - b);
    assert.deepEqual(orders, Array.from({ length: 52 }, (_, i) => i + 1));
  });

  it('should have all category labels defined', () => {
    for (const skill of Object.values(SEO_SKILLS)) {
      assert.ok(CATEGORIES[skill.category], `Undefined category: ${skill.category}`);
    }
  });

  it('should have 15 on-page skills', () => {
    const count = Object.values(SEO_SKILLS).filter(s => s.category === 'on-page').length;
    assert.equal(count, 15);
  });

  it('should have 10 technical skills', () => {
    const count = Object.values(SEO_SKILLS).filter(s => s.category === 'technical').length;
    assert.equal(count, 10);
  });

  it('should have 8 strategy skills', () => {
    const count = Object.values(SEO_SKILLS).filter(s => s.category === 'strategy').length;
    assert.equal(count, 8);
  });

  it('should have 5 local skills', () => {
    const count = Object.values(SEO_SKILLS).filter(s => s.category === 'local').length;
    assert.equal(count, 5);
  });

  it('should have 5 link skills', () => {
    const count = Object.values(SEO_SKILLS).filter(s => s.category === 'links').length;
    assert.equal(count, 5);
  });

  it('should have 5 analytics skills', () => {
    const count = Object.values(SEO_SKILLS).filter(s => s.category === 'analytics').length;
    assert.equal(count, 5);
  });

  it('should have 4 llmo skills', () => {
    const count = Object.values(SEO_SKILLS).filter(s => s.category === 'llmo').length;
    assert.equal(count, 4);
  });

  it('should generate valid SKILL.md content', () => {
    const skill = SEO_SKILLS['title-meta-optimizer'];
    const content = generateSkillContent('title-meta-optimizer', skill);
    assert.ok(content.includes('name: title-meta-optimizer'));
    assert.ok(content.includes('description:'));
    assert.ok(content.includes('52'));
    assert.ok(content.includes('title-meta-optimizer'));
  });

  it('should have names and descriptions for all skills', () => {
    for (const [key, skill] of Object.entries(SEO_SKILLS)) {
      assert.ok(skill.name, `Missing name for ${key}`);
      assert.ok(skill.description, `Missing description for ${key}`);
      assert.ok(skill.name.length > 2, `Name too short for ${key}`);
      assert.ok(skill.description.length > 10, `Description too short for ${key}`);
    }
  });

  it('should have gsc-analysis and ai-overview-optimization skills', () => {
    assert.ok(SEO_SKILLS['gsc-analysis'], 'Missing gsc-analysis');
    assert.ok(SEO_SKILLS['ai-overview-optimization'], 'Missing ai-overview-optimization');
    assert.ok(SEO_SKILLS['event-schema'], 'Missing event-schema');
    assert.ok(SEO_SKILLS['content-gap'], 'Missing content-gap');
  });
});
