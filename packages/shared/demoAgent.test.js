import { describe, expect, it } from 'vitest'
import { LINES, newConversation, reply, understand } from './siteCopy/demoAgent.js'

// The free demo agent on /demos: the same questions asked the way people really write them (typos,
// shorthand, Roman Urdu, long sentences), follow-ups that need memory, questions outside Deskavo,
// and a demo booking that is shown back but never saved.

const ask = (text) => reply(newConversation(), text).ids
const talk = (...messages) => {
  let ctx = newConversation()
  return messages.map((m) => {
    const r = reply(ctx, m)
    ctx = r.ctx
    return r
  })
}

describe('demo agent: one question, many ways of asking', () => {
  it.each([
    // What Deskavo is
    ['wat is deskavo', 'what'],
    ['tell me abt ur company', 'what'],
    ['deskavo kya krta hai', 'what'],
    ['show me ur catlog', 'catalog'],
    ['tell me about deskavo catalog', 'catalog'],
    ['wht servises u offer', 'catalog'],
    ['is this like chatbot or what', 'different'],
    // My business
    ['i am doctor i am running dental clinic how your plan help me', 'biz-clinic'],
    ['i hav salon can this help get more booking', 'biz-salon'],
    ['we r real estate agency 5 agents', 'biz-realestate'],
    ['my auto shop miss lot of calls', 'biz-auto'],
    ['restaurent owner here', 'biz-restaurant'],
    ['plumber, i miss calls at nite', 'biz-trades'],
    ['mera clinic hai kia faida ho ga', 'biz-clinic'],
    ['how it benifit my busniess', 'benefit'],
    ['how will this help my business', 'benefit'],
    ['i run small business, worth it?', 'benefit'],
    ['what u will automate for me', 'automate'],
    // Price and plans
    ['how much', 'price'],
    ['pirce??', 'price'],
    ['kitne ka hai', 'price'],
    ['any setup fees or hiden charges', 'setupfee'],
    ['free trail?', 'trial'],
    ['can i cancle anytime', 'cancel'],
    ['wat if i use too much', 'limit'],
    ['which plan best for me', 'ask-business'],
    // Voice receptionist
    ['r u a robot', 'ai'],
    ['u real person?', 'ai'],
    ['do u work on sunday night', 'hours'],
    ['can i keep my number', 'number'],
    ['u speak french', 'language'],
    ['parlez-vous français', 'language'],
    ['can u pass call to me', 'transfer'],
    ['wat if u dont know answer', 'unknown'],
    // Website and WhatsApp
    ['works on whatsap?', 'channels'],
    ['my current whatsapp no work?', 'wanumber'],
    ['how to put on my website i dont know coding', 'addsite'],
    ['customers know its AI on whatsapp?', 'waai'],
    ['website chat and whatsapp both in one place', 'rec-web-wa'],
    // Bookings and leads
    ['can it book apointment', 'booking'],
    ['it check my calender?', 'booking'],
    ['appointment confirm khud krta hai?', 'booking'],
    ['how i know new customer came', 'notify'],
    ['my staff can follow up leads?', 'followup'],
    // Data and trust
    ['is my patient data safe', 'data'],
    ['do u record calls', 'data'],
    ['will it lie or make up price', 'madeup'],
    // Small talk
    ['hii', 'hello'],
    ['hw r u', 'hello'],
    ['hello can I talk to a person', 'person'],
    ['ok thx bye', 'bye'],
  ])('%s → %s', (question, line) => {
    expect(ask(question)).toEqual([line])
  })
})

describe('demo agent: outside Deskavo', () => {
  it.each(['tell me a joke', 'wats 2+2', 'who is best cricketer', 'do you like pizza', 'asdf qwerty'])('declines "%s"', (q) => {
    expect(ask(q)).toEqual(['offtopic'])
  })

  it('never answers with a pass-it-on line, and stops after the third off-topic question', () => {
    const r = talk('tell me a joke', 'weather today', 'who won the match')
    expect(r.map((x) => x.ids[0])).toEqual(['offtopic', 'offtopic', 'offtopic-again'])
    expect(Object.values(LINES).map((l) => (typeof l.text === 'string' ? l.text : '')).join(' ')).not.toMatch(/Good question/)
  })

  it('declines advice, and helps when a question about Deskavo is unclear', () => {
    expect(ask('can u fix my teeth')).toEqual(['advice'])
    expect(ask('the thingy with stuff for customers')).toEqual(['unclear'])
    expect(talk('the thingy for customers', 'that other stuff with the customers')[1].ids).toEqual(['unclear2'])
    expect(ask('what can you do')).toEqual(['automate'])
  })
})

describe('demo agent: memory', () => {
  it('remembers the business, suggests a plan, prices it for that business and adds WhatsApp', () => {
    const [biz, channel, price, more, also, bye] = talk(
      'i am doctor i am running dental clinic how your plan help me',
      'mostly phone',
      'and how much for that',
      'tell me more',
      'ok and whatsapp also?',
      'ok thx bye',
    )
    expect(biz.text).toMatch(/^For your dental clinic, /)
    expect(biz.chips).toEqual(['Phone', 'Website', 'WhatsApp', 'All of them'])
    expect(channel.ids).toEqual(['rec-receptionist'])
    expect(price.text).toMatch(/For your dental clinic, the AI Receptionist is C\$79 a month/)
    expect(more.ids).toEqual(['more-receptionist'])
    expect(also.ids).toEqual(['rec-phone-wa'])
    expect(bye.end).toBe(true)
  })

  it('asks what the business is, then how customers reach it', () => {
    const [q, biz, rec] = talk('what can you do for my business', 'salon', 'all of them')
    expect(q.ids).toEqual(['benefit'])
    expect(q.chips).toContain('Salon')
    expect(biz.ids).toEqual(['biz-salon'])
    expect(rec.ids).toEqual(['rec-all'])
  })

  it('still helps a business it has no special answer for', () => {
    expect(talk('how will it help me', 'i sell custom furniture')[1].ids).toEqual(['biz-other'])
  })
})

describe('demo agent: a demo booking, shown back and never saved', () => {
  it('asks one thing at a time, answers a question in the middle, and ends with the card', () => {
    const r = talk('i want book apointment', 'teeth cleaning', 'next friday evening', 'how much is it?', 'ali', 'abc', '555 010 1234')
    expect(r.map((x) => x.ids)).toEqual([['book-service'], ['book-time'], ['book-name'], ['price', 'book-name'], ['book-contact'], ['book-contact-again'], ['book-done']])
    expect(r[4].text).toBe('Thanks, Ali. And the best phone number or email to reach you?')
    expect(r[6].card).toEqual({ service: 'teeth cleaning', time: 'next friday evening', name: 'Ali', contact: '555 010 1234' })
    expect(r[6].text).toMatch(/nothing was booked or saved/)
  })

  it('takes everything given in one sentence and only asks for the rest', () => {
    const [first, last] = talk("book cleaning friday 5pm, i'm ali", 'ali@example.com')
    expect(first.ids).toEqual(['book-contact'])
    expect(last.card).toEqual({ service: 'cleaning', time: 'friday 5pm', name: 'Ali', contact: 'ali@example.com' })
  })

  it('offers to try after the booking answer, and stops when asked', () => {
    const [cap, yes, stop] = talk('can it book appointments', 'yes', 'never mind')
    expect(cap.ids).toEqual(['booking'])
    expect(yes.ids).toEqual(['book-service'])
    expect(stop.ids).toEqual(['book-stop'])
  })
})

describe('demo agent: reading messy text', () => {
  it('corrects typos to the words it knows, and leaves greetings and names alone', () => {
    expect(understand('Busniess catlaog calender, pirce!')).toBe('business catalog calendar price')
    expect(understand('salam, show me')).toBe('salam show me')
    expect(understand('Parlez-vous Français')).toBe('parlez vous francais')
  })
})
