import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { DashboardLayout } from '@/components/layout/dashboard-layout';

export default function HomePage() {
  return (
    <DashboardLayout>
      {/* Hero Section */}
      <div className="max-w-4xl mx-auto text-center py-16">
        <h1 className="text-5xl md:text-6xl font-bold text-slate-900 mb-6">
          Commercial Permit Intelligence
        </h1>
        <p className="text-xl text-slate-600 mb-8">
          AI-powered alerts for municipal permits, zoning cases, and development projects.
          Stay ahead of commercial development opportunities in your market.
        </p>
        <div className="flex gap-4 justify-center">
          <Link href="/permits">
            <Button variant="primary" size="lg">
              Explore Permits
            </Button>
          </Link>
          <Button variant="secondary" size="lg">
            Learn More
          </Button>
        </div>
      </div>

      {/* Features Grid */}
      <div className="grid md:grid-cols-3 gap-8 py-16">
        <div className="bg-white p-8 rounded-lg border border-slate-200">
          <div className="w-12 h-12 bg-primary-100 rounded-lg flex items-center justify-center mb-4">
            <svg className="w-6 h-6 text-primary-600" fill="currentColor" viewBox="0 0 20 20">
              <path d="M11 3a1 1 0 10-2 0v1a1 1 0 102 0V3zM15.657 5.343a1 1 0 00-1.414-1.414l-.707.707a1 1 0 001.414 1.414l.707-.707zM18 10a1 1 0 01-1 1h-1a1 1 0 110-2h1a1 1 0 011 1zM15.657 14.657a1 1 0 001.414-1.414l-.707-.707a1 1 0 00-1.414 1.414l.707.707zM11 17a1 1 0 102 0v-1a1 1 0 10-2 0v1zM5.343 15.657a1 1 0 00-1.414-1.414l-.707.707a1 1 0 001.414 1.414l.707-.707zM2 10a1 1 0 01 1 1h1a1 1 0 110-2H3a1 1 0 00-1 1zM5.343 5.343a1 1 0 001.414-1.414l-.707-.707a1 1 0 00-1.414 1.414l.707.707z" />
            </svg>
          </div>
          <h3 className="text-lg font-semibold text-slate-900 mb-2">Real-time Alerts</h3>
          <p className="text-slate-600">Get instant notifications for new permits and zoning cases matching your criteria.</p>
        </div>

        <div className="bg-white p-8 rounded-lg border border-slate-200">
          <div className="w-12 h-12 bg-primary-100 rounded-lg flex items-center justify-center mb-4">
            <svg className="w-6 h-6 text-primary-600" fill="currentColor" viewBox="0 0 20 20">
              <path d="M5.5 13a3.5 3.5 0 01-.369-6.98 4 4 0 117.753-1.3A4.5 4.5 0 1113.5 13H11V9.413l1.293 1.293a1 1 0 001.414-1.414l-3-3a1 1 0 00-1.414 0l-3 3a1 1 0 001.414 1.414L9 9.414V13H5.5z" />
            </svg>
          </div>
          <h3 className="text-lg font-semibold text-slate-900 mb-2">AI-Powered Extraction</h3>
          <p className="text-slate-600">Automated extraction of key data: square footage, valuation, contractors, and constraints.</p>
        </div>

        <div className="bg-white p-8 rounded-lg border border-slate-200">
          <div className="w-12 h-12 bg-primary-100 rounded-lg flex items-center justify-center mb-4">
            <svg className="w-6 h-6 text-primary-600" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M5 4a2 2 0 012-2h6a2 2 0 012 2v12a1 1 0 110 2h-6a1 1 0 110-2h6V4H7a1 1 0 100 2h1a1 1 0 000-2H7a2 2 0 00-2 2v12a2 2 0 002 2h6a2 2 0 002-2V4a2 2 0 00-2-2H7a2 2 0 00-2 2z" clipRule="evenodd" />
            </svg>
          </div>
          <h3 className="text-lg font-semibold text-slate-900 mb-2">Multi-City Coverage</h3>
          <p className="text-slate-600">Monitor multiple municipalities and states from a single dashboard.</p>
        </div>
      </div>

      {/* Stats Section */}
      <div className="grid md:grid-cols-4 gap-8 py-16 border-y border-slate-200">
        <div className="text-center">
          <div className="text-4xl font-bold text-primary-600 mb-2">2,847</div>
          <p className="text-slate-600">Active Permits</p>
        </div>
        <div className="text-center">
          <div className="text-4xl font-bold text-primary-600 mb-2">$8.3B</div>
          <p className="text-slate-600">Tracked Valuations</p>
        </div>
        <div className="text-center">
          <div className="text-4xl font-bold text-primary-600 mb-2">12</div>
          <p className="text-slate-600">Cities Covered</p>
        </div>
        <div className="text-center">
          <div className="text-4xl font-bold text-primary-600 mb-2">450+</div>
          <p className="text-slate-600">Active Subscribers</p>
        </div>
      </div>

      {/* CTA Section */}
      <div className="bg-primary-600 rounded-lg p-12 text-center text-white mt-16">
        <h2 className="text-3xl font-bold mb-4">Ready to stay ahead of your market?</h2>
        <p className="text-primary-100 mb-8 text-lg">
          Join 450+ commercial brokers and developers getting permit alerts daily.
        </p>
        <Button variant="secondary" size="lg" className="bg-white text-primary-600 hover:bg-slate-50">
          Start Free Trial
        </Button>
      </div>
    </DashboardLayout>
  );
}
