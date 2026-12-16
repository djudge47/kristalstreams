import React, { useState } from 'react';
import { Calendar, Clock, MapPin, Tv, Check, Star, Trophy, Shield } from 'lucide-react';
import { Link } from 'react-router-dom';

interface PPVEvent {
  id: string;
  title: string;
  date: string;
  time: string;
  venue: string;
  sport: string;
  mainEvent: string;
  description: string;
  featured: boolean;
  image: string;
}

const ppvEvents: PPVEvent[] = [
  {
    "id": "mls-cup",
    "title": "MLS Cup Final",
    "date": "December 18, 2026",
    "time": "9:00 PM ET",
    "venue": "BC Place, Vancouver",
    "sport": "MLS",
    "mainEvent": "Vancouver Whitecaps FC vs. New England Revolution",
    "description": "The 2026 league championship match.",
    "featured": true,
    "image": "/ppv/approved-dec2026/mls-cup.webp"
  },
  {
    "id": "nfl-week15",
    "title": "NFL Week 15: Saturday Showdown",
    "date": "December 19, 2026",
    "time": "5:00 PM ET",
    "venue": "Lincoln Financial Field, Philadelphia",
    "sport": "NFL",
    "mainEvent": "Seattle Seahawks at Philadelphia Eagles",
    "description": "A featured Saturday matchup.",
    "featured": true,
    "image": "/ppv/approved-dec2026/nfl-week15.webp"
  },
  {
    "id": "boxing-weight-for-it",
    "title": "Boxing: Weight for It",
    "date": "December 19, 2026",
    "time": "Start time TBA",
    "venue": "Belfast, Northern Ireland",
    "sport": "Boxing",
    "mainEvent": "Anthony Cacace vs. Nick Ball",
    "description": "A featured boxing matchup from Queensberry Promotions.",
    "featured": true,
    "image": "/ppv/approved-dec2026/boxing-weight-for-it.webp"
  },
  {
    "id": "nba-christmas",
    "title": "NBA Christmas Day",
    "date": "December 25, 2026",
    "time": "12:00 PM ET",
    "venue": "Madison Square Garden, New York",
    "sport": "NBA",
    "mainEvent": "San Antonio Spurs at New York Knicks",
    "description": "A marquee Christmas Day matchup.",
    "featured": true,
    "image": "/ppv/approved-dec2026/nba-christmas.webp"
  },
  {
    "id": "nhl-winter-classic",
    "title": "2027 NHL Winter Classic",
    "date": "December 31, 2026",
    "time": "6:00 PM ET",
    "venue": "Rice-Eccles Stadium, Utah",
    "sport": "NHL",
    "mainEvent": "Colorado Avalanche vs. Utah Mammoth",
    "description": "An outdoor hockey showcase to close out the year.",
    "featured": true,
    "image": "/ppv/approved-dec2026/nhl-winter-classic.webp"
  },
  {
    "id": "wwe-raw",
    "title": "WWE Monday Night Raw",
    "date": "January 4, 2027",
    "time": "7:30 PM ET · arena start",
    "venue": "Frost Bank Center, San Antonio",
    "sport": "WWE",
    "mainEvent": "Rey Mysterio's last time in San Antonio",
    "description": "Arena start is listed; broadcast time is not yet confirmed.",
    "featured": true,
    "image": "/ppv/approved-dec2026/wwe-raw.webp"
  },
  {
    "id": "ufc-dallas",
    "title": "UFC Fight Night: Rodriguez vs. Garcia",
    "date": "January 16, 2027",
    "time": "8:00 PM ET · main card",
    "venue": "American Airlines Center, Dallas",
    "sport": "UFC",
    "mainEvent": "Yair Rodriguez vs. Steve Garcia",
    "description": "A featured UFC Fight Night matchup in Dallas.",
    "featured": true,
    "image": "/ppv/approved-dec2026/ufc-dallas.webp"
  },
  {
    "id": "mlb-opening",
    "title": "MLB Opening Day 2027",
    "date": "March 25, 2027",
    "time": "Game times vary",
    "venue": "Major League ballparks",
    "sport": "MLB",
    "mainEvent": "2027 regular season · 14 scheduled games",
    "description": "Advance season preview.",
    "featured": true,
    "image": "/ppv/approved-dec2026/mlb-opening.webp"
  },
  {
    "id": "wnba-tipoff",
    "title": "WNBA Tip-Off Weekend 2027",
    "date": "May 8, 2027",
    "time": "1:00 PM ET · TV TBA",
    "venue": "Atlanta, Georgia",
    "sport": "WNBA",
    "mainEvent": "Indiana Fever at Atlanta Dream",
    "description": "Advance season preview; broadcast details to be announced.",
    "featured": true,
    "image": "/ppv/approved-dec2026/wnba-tipoff.webp"
  }
];

const sports = ['all', 'UFC', 'WWE', 'NBA', 'WNBA', 'NFL', 'Boxing', 'MLB', 'NHL', 'MLS'];
const features = [
  { icon: Tv, title: '4K Quality', text: 'Crystal clear streaming in up to 4K resolution' },
  { icon: Clock, title: 'Live & On-Demand', text: 'Live streams and replays where available' },
  { icon: Shield, title: 'Event Coverage', text: 'Availability varies by channel, event and provider' },
  { icon: Star, title: 'All Devices', text: 'Stream on any device, anywhere in the world' }
];
const faqs = [
  ['Are PPV events included in my subscription?', 'This page lists scheduled events, not a guarantee of coverage. Check your channel lineup and subscription for availability.'],
  ['Can I watch PPV events after they air?', 'Replay availability depends on the channel and event.'],
  ['What quality can I stream PPV events in?', 'Where available, HD and 4K quality depends on the event, device, plan and connection.'],
  ['Can I watch on multiple devices?', 'Yes! You can stream PPV events on all your devices including Smart TVs, smartphones, tablets, computers, and streaming devices. The number of simultaneous streams depends on your subscription plan.']
];

const PayPerView: React.FC = () => {
  const [selectedSport, setSelectedSport] = useState('all');
  const filteredEvents = selectedSport === 'all' ? ppvEvents : ppvEvents.filter(event => event.sport === selectedSport);

  return (
    <div className="min-h-screen bg-dark-300 py-20">
      <div className="container mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-16">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-primary/10 rounded-full mb-6"><Trophy className="w-8 h-8 text-primary" /></div>
          <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold text-white mb-6">Upcoming PPV Events</h1>
          <p className="text-xl text-gray-400 max-w-3xl mx-auto mb-8">Explore upcoming fights, games, and shows in 2026 and 2027. Check channel and event availability before viewing.</p>
        </div>
        <div className="grid md:grid-cols-4 gap-6 mb-16">
          {features.map(({ icon: Icon, title, text }) => (
            <div key={title} className="bg-dark-100 rounded-xl p-6 border border-gray-800 text-center">
              <div className="inline-flex items-center justify-center w-12 h-12 bg-primary/10 rounded-full mb-4"><Icon className="w-6 h-6 text-primary" /></div>
              <h3 className="text-lg font-semibold text-white mb-2">{title}</h3><p className="text-gray-400 text-sm">{text}</p>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap justify-center gap-4 mb-12">
          {sports.map(sport => (
            <button key={sport} onClick={() => setSelectedSport(sport)} className={`px-6 py-3 rounded-lg font-medium transition-all duration-300 ${selectedSport === sport ? 'bg-primary text-white shadow-lg shadow-primary/20' : 'bg-dark-100 text-gray-400 border border-gray-800 hover:border-primary hover:text-white'}`}>{sport === 'all' ? 'All Events' : sport}</button>
          ))}
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8 mb-16">
          {filteredEvents.map(event => (
            <div key={event.id} className="bg-dark-100 rounded-xl overflow-hidden border border-gray-800 hover:border-primary transition-all duration-300 group">
              <div className="aspect-video overflow-hidden bg-black">
                <img src={event.image} alt={event.title} width={1920} height={1080} loading="lazy" decoding="async" className="block w-full h-full object-contain" />
              </div>
              <div className="p-6">
                <div className="flex items-center gap-2 mb-3"><span className="text-xs font-semibold uppercase tracking-wide text-primary">{event.sport}</span></div>
                <h3 className="text-2xl font-bold text-white mb-3 group-hover:text-primary transition-colors">{event.title}</h3>
                <p className="text-gray-400 mb-4">{event.description}</p>
                <div className="space-y-3 mb-6">
                  <div className="flex items-start gap-3"><Trophy className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" /><div><p className="text-sm text-gray-500">Main Event</p><p className="text-white font-medium">{event.mainEvent}</p></div></div>
                  <div className="flex items-start gap-3"><Calendar className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" /><div><p className="text-sm text-gray-500">Date & Time</p><p className="text-white font-medium">{event.date}</p><p className="text-gray-400 text-sm">{event.time}</p></div></div>
                  <div className="flex items-start gap-3"><MapPin className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" /><div><p className="text-sm text-gray-500">Venue</p><p className="text-white font-medium">{event.venue}</p></div></div>
                </div>
                <div className="flex items-center gap-2 text-primary"><Check className="w-5 h-5" /><span className="text-sm font-medium">Check channel availability</span></div>
              </div>
            </div>
          ))}
        </div>
        <div className="bg-gradient-to-r from-primary/10 to-red-900/10 rounded-2xl border border-primary/20 p-8 md:p-12 text-center">
          <h2 className="text-3xl md:text-4xl font-bold text-white mb-4">Never Miss a Moment</h2>
          <p className="text-xl text-gray-300 mb-8 max-w-2xl mx-auto">Explore Kristal Streams plans and check the channel lineup for event availability.</p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Link to="/pricing" className="bg-primary hover:bg-red-700 text-white px-8 py-4 rounded-lg font-semibold text-lg transition-all duration-300 hover:shadow-lg hover:shadow-primary/20 inline-block">View Pricing Plans</Link>
            <Link to="/free-trial" className="border-2 border-primary text-primary hover:bg-primary hover:text-white px-8 py-4 rounded-lg font-semibold text-lg transition-all duration-300 inline-block">Trial Availability</Link>
          </div>
        </div>
        <div className="mt-20 max-w-4xl mx-auto">
          <h2 className="text-3xl font-bold text-white text-center mb-12">PPV Frequently Asked Questions</h2>
          <div className="space-y-6">{faqs.map(([question, answer]) => <div key={question} className="bg-dark-100 rounded-xl p-6 border border-gray-800"><h3 className="text-xl font-semibold text-white mb-3">{question}</h3><p className="text-gray-400">{answer}</p></div>)}</div>
        </div>
      </div>
    </div>
  );
};

export default PayPerView;
