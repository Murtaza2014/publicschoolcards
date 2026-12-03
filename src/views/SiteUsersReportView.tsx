import React, { useMemo, useState } from 'react';
import {
  Activity,
  Building2,
  CalendarDays,
  Download,
  Loader2,
  Printer,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useSchool } from '../context/SchoolContext';
import { AUTHOR_CREDIT, DEFAULT_LOGO_URL } from '../types/school';
import { generateSiteUsersReportPdf } from '../utils/exportPdf';

export const SiteUsersReportView: React.FC = () => {
  const { settings, siteUserStats, siteUsersLoading, refreshSiteUserStats, showToast } = useSchool();
  const [exportingPdf, setExportingPdf] = useState(false);

  const stats = useMemo(
    () =>
      siteUserStats ?? {
        totalUsers: 1,
        totalWorkspaces: 1,
        activeTodayDate: new Date().toISOString().slice(0, 10),
        activeTodayCount: 1,
        activeLast7DaysCount: 1,
        activeLast30DaysCount: 1,
        monthlySignups: [{ month: new Date().toISOString().slice(0, 7), count: 1 }],
        recentActivity: [],
      },
    [siteUserStats]
  );

  const handleRefresh = async () => {
    try {
      await refreshSiteUserStats();
      showToast('Site user report refreshed.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to refresh site user stats', 'error');
    }
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await generateSiteUsersReportPdf({ settings, stats });
      showToast('Site Users Report PDF downloaded.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to export PDF', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const chartData = useMemo(() => {
    if (stats.monthlySignups && stats.monthlySignups.length > 0) {
      return stats.monthlySignups;
    }
    return [{ month: stats.activeTodayDate.slice(0, 7), count: stats.totalUsers }];
  }, [stats]);

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Site Users &amp; Activity Report</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Live non-PII summary of total registered users and active portal usage, visible to all signed-in users.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={siteUsersLoading}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {siteUsersLoading ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#0F5132]" />
            ) : (
              <RefreshCw className="w-4 h-4 text-[#0F5132]" />
            )}
            Refresh
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={exportingPdf}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {exportingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4 text-[#0F5132]" />
            )}
            Download PDF
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-xs sm:text-sm font-semibold hover:bg-[#0c4228] whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Print Report
          </button>
        </div>
      </div>

      {/* Institutional Report Sheet */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="w-12 h-12 rounded-xl border border-slate-200 bg-white p-1 shrink-0 flex items-center justify-center overflow-hidden">
            <img
              src={settings.logoUrl || DEFAULT_LOGO_URL}
              alt="School Crest"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = DEFAULT_LOGO_URL;
              }}
            />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 uppercase truncate">
              {settings.schoolName}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Site-Wide Users Report · Date Reference:{' '}
              <span className="font-mono-num font-semibold text-slate-800">
                {stats.activeTodayDate}
              </span>{' '}
              · 30-Day Active Users:{' '}
              <span className="font-mono-num font-semibold text-[#0F5132]">
                {stats.activeLast30DaysCount}
              </span>
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F5132] shrink-0">
            <ShieldCheck className="w-4 h-4" />
            Open to all site users (Non-PII)
          </div>
        </div>

        {/* 4 Tabular KPI Cards */}
        <div className="p-5 sm:p-6 grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 border-b border-slate-200">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-emerald-900">Total Site Users</span>
              <Users className="w-4 h-4 text-[#0F5132]" />
            </div>
            <p className="text-2xl sm:text-3xl font-bold font-mono-num text-[#0F5132] mt-1">
              {stats.totalUsers}
            </p>
            <p className="text-[11px] text-emerald-800/80 mt-1">Registered accounts</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">Active Today</span>
              <Activity className="w-4 h-4 text-[#0F5132]" />
            </div>
            <p className="text-2xl sm:text-3xl font-bold font-mono-num text-slate-900 mt-1">
              {stats.activeTodayCount}
            </p>
            <p className="text-[11px] text-slate-500 font-mono-num mt-1">
              {stats.activeTodayDate}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">Active Last 7 Days</span>
              <CalendarDays className="w-4 h-4 text-slate-600" />
            </div>
            <p className="text-2xl sm:text-3xl font-bold font-mono-num text-slate-900 mt-1">
              {stats.activeLast7DaysCount}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">Weekly engagement</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">School Workspaces</span>
              <Building2 className="w-4 h-4 text-slate-600" />
            </div>
            <p className="text-2xl sm:text-3xl font-bold font-mono-num text-slate-900 mt-1">
              {stats.totalWorkspaces}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">Active examination portals</p>
          </div>
        </div>

        {/* Monthly Signup Growth Chart */}
        <div className="p-5 sm:p-6 border-b border-slate-200">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-slate-900">Monthly New User Signups</h3>
            <span className="text-xs text-slate-500 font-mono-num">
              {chartData.length} month{chartData.length === 1 ? '' : 's'} tracked
            </span>
          </div>
          <div className="w-full h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fill: '#475569', fontSize: 11 }}
                  axisLine={{ stroke: '#CBD5E1' }}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#475569', fontSize: 11 }}
                  axisLine={{ stroke: '#CBD5E1' }}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '10px',
                    borderColor: '#CBD5E1',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" name="Registered Users" fill="#0F5132" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Sanitized Non-PII Recent User Activity Table */}
        <div className="p-5 sm:p-6">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-slate-900">
              Recent User Activity Summary
            </h3>
            <span className="text-xs text-slate-500">
              Display names &amp; dates only (emails hidden for privacy)
            </span>
          </div>

          {stats.recentActivity.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-6 text-center text-sm text-slate-600">
              Recent activity rows will appear automatically as registered users sign in.
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs sm:text-sm text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <th className="py-2.5 px-3 text-center w-12">Sr.</th>
                    <th className="py-2.5 px-3">User Display Name</th>
                    <th className="py-2.5 px-3">Account Role</th>
                    <th className="py-2.5 px-3 text-center">Joined Date</th>
                    <th className="py-2.5 px-3 text-center">Last Active</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {stats.recentActivity.map((item, idx) => (
                    <tr key={`${item.name}-${idx}`} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 text-center font-mono-num text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">{item.name}</td>
                      <td className="py-2.5 px-3 text-slate-700">{item.accountRole}</td>
                      <td className="py-2.5 px-3 text-center font-mono-num text-slate-600">
                        {item.joinedDate}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono-num text-[#0F5132] font-medium">
                        {item.lastActiveDate}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Institutional Attribution Footer */}
        <div className="px-6 py-3 border-t border-slate-200 bg-slate-50/70 text-center text-xs font-medium text-slate-600">
          {AUTHOR_CREDIT}
        </div>
      </div>
    </div>
  );
};
