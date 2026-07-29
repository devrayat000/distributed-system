import React from "react";
import { Link } from "react-router";
import type { Route } from "./+types/home";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "~/components/ui/card";
import { Button } from "~/components/ui/button";
import { Badge } from "~/components/ui/badge";
import { ClientChart } from "~/components/client-chart";
import { Building2, Package, Receipt, Users, ArrowUpRight } from "lucide-react";

export default function Home({ loaderData }: Route.ComponentProps) {
  return (
    <div className="p-8 max-w-7xl mx-auto space-y-8 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-800 pb-6 gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Operations Dashboard</h1>
          <p className="text-sm text-slate-400">Multi-Tenant Lead-to-Cash ERP & CRM System</p>
        </div>
        <div className="flex items-center gap-3">
          <Badge variant="outline" className="px-3 py-1">Org: Acme Corp (org_demo_123)</Badge>
          <Badge variant="default" className="px-3 py-1">Role: Admin</Badge>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-slate-400">Total Pipeline</CardTitle>
            <Building2 className="h-4 w-4 text-sky-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">$378,000</div>
            <p className="text-xs text-slate-400 mt-1">+12% from last month</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-slate-400">Reserved Stock</CardTitle>
            <Package className="h-4 w-4 text-emerald-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">1,420 SKUs</div>
            <p className="text-xs text-slate-400 mt-1">Advisory locks active</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-slate-400">Ledger Revenue</CardTitle>
            <Receipt className="h-4 w-4 text-rose-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">$214,500</div>
            <p className="text-xs text-slate-400 mt-1">Balanced double-entry</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-slate-400">Active Accounts</CardTitle>
            <Users className="h-4 w-4 text-indigo-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">48 Clients</div>
            <p className="text-xs text-slate-400 mt-1">Multi-tenant isolated</p>
          </CardContent>
        </Card>
      </div>

      {/* Chart & Quick Navigation */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Sales Revenue Performance</CardTitle>
            <CardDescription>Closed won deal revenue over time</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            <ClientChart />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Domain Microservices</CardTitle>
            <CardDescription>Direct module access</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Link to="/crm" className="block">
              <Button variant="outline" className="w-full justify-between">
                <span>CRM Sales Pipeline</span>
                <ArrowUpRight className="h-4 w-4 text-sky-400" />
              </Button>
            </Link>

            <Link to="/inventory" className="block">
              <Button variant="outline" className="w-full justify-between">
                <span>Inventory Engine</span>
                <ArrowUpRight className="h-4 w-4 text-emerald-400" />
              </Button>
            </Link>

            <Link to="/finance" className="block">
              <Button variant="outline" className="w-full justify-between">
                <span>Financial Ledger</span>
                <ArrowUpRight className="h-4 w-4 text-rose-400" />
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
