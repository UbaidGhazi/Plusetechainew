import { describe, expect, it } from 'vitest'
import { LINES, newConversation, reply, understand } from './siteCopy/demoAgent.js'

// The free demo agent on /demos: the same questions asked the way people really write them (typos,
// shorthand, Roman Urdu, long sentences), follow-ups that need memory, questions outside Deskavo,
// and a demo booking that is shown back but never saved.

// "Today" for every test: Monday 21 December 2026, 10 am.
const NOW = new Date(2026, 11, 21, 10, 0)
const ask = (text) => reply(newConversation(), text, NOW).ids
const talk = (...messages) => {
  let ctx = newConversation()
  return messages.map((m) => {
    const r = reply(ctx, m, NOW)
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
    ['hii', 'hi'],
    ['hi', 'hi'],
    ['salam', 'hi'],
    ['hi how are you', 'hello'],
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
    const r = talk('i want book apointment', 'teeth cleaning', 'next friday evening', 'how much is it?', 'yes', 'ali', 'yes', 'abc', '555 010 1234')
    expect(r.map((x) => x.ids)).toEqual([['book-intro', 'book-service'], ['book-time'], ['book-holiday'], ['price', 'book-holiday'], ['book-slot'], ['book-name-check'], ['book-contact'], ['book-contact-again'], ['book-contact-check']])
    expect(r[2].text).toBe('We’re closed that day for a holiday. The next open day is Monday, 28 December 2026 at 4:00 pm. Does that work?')
  })

  it('takes everything given in one sentence and only asks for the rest', () => {
    const [first, yes, name, mail, ok, send] = talk("book cleaning friday 5pm, i'm ali", 'yes', 'yes', 'ali@example.com', 'yes', 'yes')
    expect(first.ids).toEqual(['book-intro', 'book-holiday'])
    expect(yes.ids).toEqual(['book-name-check'])
    expect(name.ids).toEqual(['book-contact'])
    expect(mail.text).toBe('Your email is ali@example.com, is that correct?')
    expect(ok.ids).toEqual(['book-final'])
    expect(send.card).toEqual({ service: 'Cleaning', time: 'Monday, 28 December 2026 at 4:00 pm', name: 'Ali', contact: 'ali@example.com' })
  })

  it('offers to try after the booking answer, and stops when asked', () => {
    const [cap, yes, stop] = talk('can it book appointments', 'yes', 'never mind')
    expect(cap.ids).toEqual(['booking'])
    expect(yes.ids).toEqual(['book-intro', 'book-service'])
    expect(stop.ids).toEqual(['book-stop'])
  })
})

// Added 21 Dec 2026: short replies, the demo notice, name spelling, the calendar and contact checks.
describe('demo agent: short replies are never refused', () => {
  it.each(['ok', 'okay', 'hmm', 'no', 'nope', 'cool', 'theek hai', 'acha', 'got it', 'yes'])('"%s" carries on politely', (q) => {
    expect(ask(q)).toEqual(['ack'])
  })

  it('reads "ok" and "no" as the answer to the last question', () => {
    expect(talk('can it book appointments', 'ok')[1].ids).toEqual(['book-intro', 'book-service'])
    expect(talk('can it book appointments', 'no')[1].ids).toEqual(['ack'])
    expect(talk('what can you do for my business', 'ok')[1].ids).toEqual(['ask-business'])
  })
})

describe('demo agent: booking, the way a receptionist would', () => {
  it('says it is a demo, and takes the service from "tell me what you’d like to book"', () => {
    const [, haircut] = talk('can it book appointments', 'haircut')
    expect(haircut.ids).toEqual(['book-intro', 'book-time'])
    expect(haircut.text).toMatch(/^Just so you know, this is a demo/)
    expect(haircut.ctx.booking.service).toBe('Haircut')
  })

  it('repeats the name letter by letter and takes a correction', () => {
    const r = talk('book a haircut', 'monday 2pm', 'uh my name is ubad', 'no its ubaid', 'yes')
    expect(r[2].text).toBe('Thanks! I have your name as U-B-A-D, Ubad. Is that right?')
    expect(r[3].text).toBe('Thanks! I have your name as U-B-A-I-D, Ubaid. Is that right?')
    expect(r[4].text).toBe('Thanks, Ubaid. And the best phone number or email to reach you?')
  })

  it('asks for the spelling after a plain no, and joins spelled letters', () => {
    const r = talk('book a haircut', 'monday 2pm', 'sara khan', 'no', 's a r a h')
    expect(r[3].ids).toEqual(['book-name-spell'])
    expect(r[4].text).toBe('Thanks! I have your name as S-A-R-A-H, Sarah. Is that right?')
  })

  it('does not take a sentence or a question as a name', () => {
    expect(talk('book a haircut', 'monday 2pm', 'i want to book')[2].ids).toEqual(['book-name-again'])
    expect(talk('book a haircut', 'monday 2pm', 'ok')[2].ids).toEqual(['book-name-again'])
    expect(talk('book a haircut', 'monday 2pm', 'how much is it')[2].ids).toEqual(['price', 'book-name-ask'])
  })
})

describe('demo agent: the calendar', () => {
  const at = (when) => talk('book a cleaning', when)[1]
  it.each([
    ['28 jan 2025', 'book-past'],
    ['march 3 2024', 'book-past'],
    ['30 feb', 'book-baddate'],
    ['31 april', 'book-baddate'],
    ['this saturday 2pm', 'book-weekend'],
    ['sunday at 3', 'book-weekend'],
    ['25 december 11am', 'book-holiday'],
    ['tomorrow at 10 pm', 'book-late'],
    ['tuesday 7am', 'book-late'],
    ['10 june', 'book-far'],
    ['20262027', 'book-nodate'],
    ['whenever', 'book-nodate'],
    ['today 9am', 'book-past'],
    ['kal 11am', 'book-slot'],
    ['28 january 3pm', 'book-slot'],
    ['next friday morning', 'book-holiday'],
    ['monday', 'book-hour'],
    ['at 2', 'book-day'],
  ])('"%s" → %s', (when, id) => {
    expect(at(when).ids).toEqual([id])
  })

  it('names the real day and date', () => {
    expect(at('28 january 3pm').text).toBe('Good news, Thursday, 28 January 2027 at 3:00 pm is open. May I have your name?')
    expect(at('30 feb').text).toBe('February doesn’t have a 30th. Which day did you mean?')
    expect(at('tomorrow at 10 pm').text).toBe('We’re open 9 am to 5 pm. Would Tuesday, 22 December 2026 at 4:00 pm work instead?')
  })

  it('takes the suggested day on yes, or another day instead', () => {
    expect(talk('book a cleaning', 'saturday 2pm', 'yes')[2].text).toBe('Good news, Monday, 28 December 2026 at 2:00 pm is open. May I have your name?')
    expect(talk('book a cleaning', 'saturday 2pm', 'tuesday 2pm')[2].ids).toEqual(['book-slot'])
    expect(talk('book a cleaning', 'saturday 2pm', 'no')[2].ids).toEqual(['book-time'])
  })

  it('puts a day and a time given in two messages together', () => {
    expect(talk('book a cleaning', 'monday', 'at 2')[2].text).toBe('Good news, Monday, 28 December 2026 at 2:00 pm is open. May I have your name?')
  })
})

describe('demo agent: phone and email', () => {
  const contact = (said) => talk('book a haircut', 'monday 2pm', 'ali', 'yes', said)[4]
  it.each([
    ['20262027', 'book-contact-bad'],
    ['0300 123', 'book-contact-bad'],
    ['ali@gmail', 'book-email-bad'],
    ['abc', 'book-contact-again'],
    ['call me maybe', 'person'],
    ['555 010 0123', 'book-contact-check'],
    ['+1 555 010 0123', 'book-contact-check'],
    ['03001234567', 'book-contact-check'],
    ['ali@gmail.com', 'book-contact-check'],
  ])('"%s" → %s', (said, id) => {
    expect(contact(said).ids[0]).toBe(id)
  })

  it('reads the number back, and takes a corrected one', () => {
    expect(contact('5550100123').text).toBe('Your number is 555 010 0123, is that correct?')
    const r = talk('book a haircut', 'monday 2pm', 'ali', 'yes', 'ali@gmail.com', 'no', '555 010 0199')
    expect(r[5].ids).toEqual(['book-contact-fix'])
    expect(r[6].text).toBe('Your number is 555 010 0199, is that correct?')
  })
})

describe('demo agent: a whole booking', () => {
  it('sums up before sending, lets the visitor change the time, then shows the card', () => {
    const r = talk('book teeth cleaning', 'monday 2pm', 'sara', 'yes', '555 010 0199', 'yes', 'change the time', 'tuesday 11am', 'yes')
    expect(r[5].text).toBe('Here’s your request: Teeth cleaning, Monday, 28 December 2026 at 2:00 pm, for Sara, 555 010 0199. Shall I send it to the team?')
    expect(r[5].chips).toEqual(['Yes', 'No'])
    expect(r[7].ids).toEqual(['book-final'])
    expect(r[8].ids).toEqual(['book-sent'])
    expect(r[8].text).toMatch(/nothing was booked or saved/)
    expect(r[8].card).toEqual({ service: 'Teeth cleaning', time: 'Tuesday, 22 December 2026 at 11:00 am', name: 'Sara', contact: '555 010 0199' })
  })

  it('shows the request filling in for the voice call', () => {
    const r = talk('book a haircut', 'monday 2pm', 'ali')
    expect(r[2].draft).toEqual({ service: 'Haircut', time: 'Monday, 28 December 2026 at 2:00 pm', name: 'Ali', contact: null })
  })

  it('stops when asked, at any step', () => {
    expect(talk('book a haircut', 'monday 2pm', 'cancel')[2].ids).toEqual(['book-stop'])
  })
})

describe('demo agent: reading messy text', () => {
  it('corrects typos to the words it knows, and leaves greetings and names alone', () => {
    expect(understand('Busniess catlaog calender, pirce!')).toBe('business catalog calendar price')
    expect(understand('salam, show me')).toBe('salam show me')
    expect(understand('Parlez-vous Français')).toBe('parlez vous francais')
  })
})
