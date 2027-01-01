"""Local-currency, per-share valuation. One process per worker (QuantLib's
evaluation date is global). No historical volatility is substituted for IV.
"""
import datetime as dt
import math
import QuantLib as ql

DC = ql.Actual365Fixed()
CAL = ql.NullCalendar()
ENGINE = 'QuantLib ' + ql.__version__
T_STEPS, X_STEPS = 150, 300
THETA_METHOD = 'BSM-continuation-ACT365'
GRID_POLICY = 'adaptive-1'
FINE_GRID = (300,720)
CHECK_GRID = (480,1200)
LAST_GRID = (640,1920)


def theta_at(spot, r, q, sigma, value, delta, gamma):
    # In the continuation region, dV/dt + (r-q) S V_S
    # + sigma² S² V_SS / 2 - r V = 0. A premium AT the intrinsic
    # floor is rejected by solve() as it cannot identify volatility.
    return (r*value - (r-q)*spot*delta - .5*(sigma*spot)**2*gamma)/365


def curve(start, value):
    return ql.YieldTermStructureHandle(ql.FlatForward(start, ql.QuoteHandle(value), DC))


class Surface:
    """Flat continuous rates and dividends. Reuse term structures across strikes."""

    def __init__(self, date, spot, rate, dividend, style='american', grid=(T_STEPS, X_STEPS)):
        if style not in ('american', 'european') or spot <= 0 or not (-.1 < rate < .4 and 0 <= dividend < 1):
            raise ValueError('无效的市场参数')
        date = dt.date.fromisoformat(date)
        self.date = start = ql.Date(date.day, date.month, date.year)
        ql.Settings.instance().evaluationDate = start
        self.style = style
        self.S, self.r, self.q = spot, rate, dividend
        self.spot, self.vol, self.interest, self.dividend = map(ql.SimpleQuote, [spot, .2, rate, dividend])
        self.process = ql.BlackScholesMertonProcess(
            ql.QuoteHandle(self.spot), curve(start, self.dividend), curve(start, self.interest),
            ql.BlackVolTermStructureHandle(ql.BlackConstantVol(start, CAL, ql.QuoteHandle(self.vol), DC)))
        self.formula = ql.AnalyticEuropeanEngine(self.process)
        self.engine = (ql.FdBlackScholesVanillaEngine(self.process, *grid, 2)
                       if style == 'american' else self.formula)
        self.grid = grid
        self.finer = {}

    def analytic(self,side):
        # With no distributions and a positive interest rate the right
        # to exercise a call early adds no value. This is an equality.
        return self.style=='european' or side=='call' and self.q==0 and self.r>0

    def refine(self,grid):
        if grid not in self.finer:
            date=dt.date(self.date.year(),self.date.month(),self.date.dayOfMonth())
            self.finer[grid]=Surface(date.isoformat(),self.S,self.r,self.q,self.style,grid)
        return self.finer[grid]

    def instrument(self, days, strike, side):
        if side not in ('call', 'put') or not (strike > 0 and days > 0):
            raise ValueError('无效合约')
        expiry = self.date + int(days)
        direct=self.analytic(side)
        exercise = (ql.EuropeanExercise(expiry) if direct else ql.AmericanExercise(self.date, expiry))
        payoff = ql.PlainVanillaPayoff(ql.Option.Call if side == 'call' else ql.Option.Put, strike)
        option = ql.VanillaOption(payoff, exercise)
        option.setPricingEngine(self.formula if direct else self.engine)
        return option

    def solve(self, days, strike, side, target):
        # A premium at the exercise floor does not uniquely identify volatility.
        S, r, q, T = self.S, self.r, self.q, days/365
        sign = 1 if side == 'call' else -1
        lower = max(0, sign*(S*math.exp(-q*T)-strike*math.exp(-r*T)))
        upper = S*math.exp(-q*T) if sign == 1 else strike*math.exp(-r*T)
        if self.style == 'american':
            lower = max(lower, sign*(S-strike))
            upper = max(upper, S if sign == 1 else strike)
        if not lower+max(1.e-8*S, 1.e-7) < target < upper:
            raise ValueError('价格贴近行权价值或超出定价范围')
        option = self.instrument(days, strike, side)

        def residual(v):
            self.vol.setValue(v)
            return option.NPV() - target

        self.interest.setValue(r)
        solver = ql.Brent()
        solver.setMaxEvaluations(60)
        # Uniform calendar time, vol in decimals per sqrt(year).
        lo = .0005
        hi = min(4., max(.35, 3*abs(math.log(S/strike))/math.sqrt(T)))
        while hi < 4 and residual(hi) < 0:
            hi = min(4., 2*hi)
        if residual(lo) >= 0 or residual(hi) < 0:
            raise ValueError('报价无法确定波动率')
        iv = solver.solve(residual, 1.e-9, min(.20, hi*.5), lo, hi)
        err = abs(residual(iv))
        return self.measure(option, days, strike, side, iv, err)

    def measure(self, option, days, strike, side, iv, err=0, trial=False):
        S, r, q = self.S, self.r, self.q
        sign = 1 if side == 'call' else -1
        self.vol.setValue(iv)
        value = option.NPV()
        intrinsic = max(0, sign*(S-strike))
        if trial and self.style == 'american' and intrinsic > 0 and value <= intrinsic + max(S*1e-8, 1e-9):
            # On the exercise floor the holder can take intrinsic now.
            # Do not apply the continuation PDE across the free boundary.
            return dict(sigma=iv, C=intrinsic, delta=sign, gamma=0, theta=0,
                        vega=0, rho=0, dayChange=0, exercise=True, error=0)
        delta, gamma = option.delta(), option.gamma()
        # The FD library's theta() uses a 0.99-day forward difference.
        # Use the local PDE derivative and report the 1-day reprice separately.
        theta = theta_at(S,r,q,iv,value,delta,gamma)

        def sensitivity(quote, x):
            # Symmetric derivative per 1 percentage point, not a 1% relative shock.
            eps = min(.0005, x/4) if quote is self.vol else .0005
            try:
                quote.setValue(x + eps)
                high = option.NPV()
                quote.setValue(x - eps)
                low = option.NPV()
                return (high-low)/(200*eps)
            finally:
                quote.setValue(x)

        if self.analytic(side):
            vega,rho=option.vega()/100,option.rho()/100
        else:
            vega, rho = sensitivity(self.vol, iv), sensitivity(self.interest, r)
        tomorrow = (self.instrument(days-1, strike, side).NPV() if days > 1
                    else max(0, sign*(S-strike)))
        numbers = dict(sigma=iv, C=value, delta=delta, gamma=gamma, theta=theta,
                       vega=vega, rho=rho, dayChange=tomorrow-value, error=err)
        if trial:
            if abs(delta) < 1e-9 and abs(value) < S*1e-10:
                return dict(sigma=iv, C=0, delta=0, gamma=0, theta=0, vega=0, rho=0, dayChange=0, error=0)
            if -1e-7 <= sign*delta <= 1+1e-7:numbers['delta'] = delta = sign*min(1,max(0, sign*delta))
            if -1e-7 <= gamma < 0:numbers['gamma'] = gamma = 0
            if -1e-7 <= vega < 0:numbers['vega'] = vega = 0
            if -1e-7 <= sign*rho < 0:numbers['rho'] = rho = 0
        if (not all(math.isfinite(x) for x in numbers.values()) or err > max(S*1.e-7, .00001)
                or not 0 <= sign*delta <= 1 or gamma < 0 or vega < 0 or sign*rho < 0):
            raise ValueError('报价附近的变化率不稳定')
        return {k: float(f'{v:.12g}') for k, v in numbers.items()}

    def fit(self, days, strike, side, target, previous=None):
        """Resolve the quote, then refine when inversion is sensitive to the grid.

        The previous fit may only come from an identical, validated quote and
        model. Calls with a zero yield and positive carry bypass spatial grids.
        """
        args=(days,strike,side,target)
        if self.analytic(side):
            if previous and previous.get('analytic'):
                return {'model':previous['model'],'analytic':True}
            return {'model':self.solve(*args),'analytic':True}
        sign=1 if side=='call' else -1
        T=days/365
        lower=max(0,sign*(self.S-strike),
                  sign*(self.S*math.exp(-self.q*T)-strike*math.exp(-self.r*T)))
        tiny=lower>0 and 0<target-lower<=self.S*.0001
        if previous and not previous.get('analytic'):
            model=previous['model']
            if previous.get('grid') and previous.get('refined')==GRID_POLICY:
                return {k:previous[k] for k in ('model','grid','refined')}
        else:
            try:
                model=self.solve(*args)
            except ValueError as exc:
                if str(exc)!='报价附近的变化率不稳定' and not (tiny and str(exc)=='报价无法确定波动率'):
                    raise
                model=None
        if (model and not tiny and 0<=sign*model['delta']<=.995 and
                min(model['gamma'],model['vega'],sign*model['rho'])>=0):
            return {'model':model}
        # A small residual alone says nothing about inversion stability.
        # Require two successive resolutions to agree on volatility and delta.
        prior=model
        for grid in (FINE_GRID,CHECK_GRID,LAST_GRID):
            try:
                fine=self.refine(grid).solve(*args)
            except (ValueError,RuntimeError):
                prior=None
                if grid==CHECK_GRID:
                    break
                continue
            if (prior and abs(fine['sigma']-prior['sigma'])<=max(.005,.01*fine['sigma'])
                    and abs(fine['delta']-prior['delta'])<=.001):
                return {'model':fine,'grid':list(grid),'refined':GRID_POLICY}
            prior=fine
        raise ValueError('换用更细的定价网格后仍无法稳定估价')


def reprice_american(params):
    if type(params) is not dict or set(params) != {'D', 'S', 'K', 'r', 'dividend', 'sigma', 'side'}:
        raise ValueError('试算条件不完整')
    if not all(type(v) in (float, int) and math.isfinite(v) for k,v in params.items() if k!='side'):
        raise ValueError('试算数值错误')
    d, k, side, vol = (params[key] for key in ('D','K','side','sigma'))
    if (not 1<=d<=730 or int(d)!=d or not 0<params['S']<=1e10 or not 0<k<=1e10
            or not .0005<=vol<=4 or side not in ('call','put')):
        raise ValueError('试算条件超出范围')
    for grid in ((T_STEPS,X_STEPS), FINE_GRID):
        # Only elapsed days matter under Actual365Fixed, flat curves and a null calendar.
        surface = Surface('2020-01-01',params['S'],params['r'],params['dividend'],grid=grid)
        try:
            contract = surface.instrument(d,k,side)
            return surface.measure(contract,d,k,side,vol,trial=True)
        except (ValueError, RuntimeError):
            if grid==FINE_GRID:raise
