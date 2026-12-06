import { Candle, Stock } from "@/types";
import { Granularity, GRANULARITIES, tradingDaysToCandles } from "./granularity";
import { changeVsPreviousSession } from "./sessions";

// ---------------------------------------------------------------------------
// Mock data generator. Produces deterministic but realistic OHLCV series so
// indicator math (lib/indicators.ts) has real numbers to operate on instead
// of static placeholders. Equity entries with a `yahooTicker` get replaced
// with real live data by lib/providers/* + app/api/market/quotes/route.ts;
// everything here is the fallback when a live fetch isn't available.
// ---------------------------------------------------------------------------

export const UNIVERSE: { symbol: string; name: string; basePrice: number; yahooTicker?: string; isIndex?: boolean }[] = [
  { symbol: "RELIANCE", name: "Reliance Industries", basePrice: 2945, yahooTicker: "RELIANCE.NS" },
  { symbol: "TCS", name: "Tata Consultancy Services", basePrice: 3820, yahooTicker: "TCS.NS" },
  { symbol: "HDFCBANK", name: "HDFC Bank", basePrice: 1612, yahooTicker: "HDFCBANK.NS" },
  { symbol: "INFY", name: "Infosys", basePrice: 1495, yahooTicker: "INFY.NS" },
  { symbol: "ICICIBANK", name: "ICICI Bank", basePrice: 1188, yahooTicker: "ICICIBANK.NS" },
  { symbol: "SBIN", name: "State Bank of India", basePrice: 824, yahooTicker: "SBIN.NS" },
  { symbol: "TMPV", name: "Tata Motors Passenger Vehicles", basePrice: 365, yahooTicker: "TMPV.NS" },
  { symbol: "TMCV", name: "Tata Motors Limited (Commercial Vehicles)", basePrice: 430, yahooTicker: "TMCV.NS" },
  { symbol: "BAJFINANCE", name: "Bajaj Finance", basePrice: 7140, yahooTicker: "BAJFINANCE.NS" },
  { symbol: "ADANIENT", name: "Adani Enterprises", basePrice: 3105, yahooTicker: "ADANIENT.NS" },
  { symbol: "WIPRO", name: "Wipro", basePrice: 512, yahooTicker: "WIPRO.NS" },
  { symbol: "HCLTECH", name: "HCL Technologies", basePrice: 1742, yahooTicker: "HCLTECH.NS" },
  { symbol: "LT", name: "Larsen & Toubro", basePrice: 3580, yahooTicker: "LT.NS" },
  { symbol: "MARUTI", name: "Maruti Suzuki", basePrice: 12480, yahooTicker: "MARUTI.NS" },
  { symbol: "SUNPHARMA", name: "Sun Pharmaceutical", basePrice: 1698, yahooTicker: "SUNPHARMA.NS" },
  { symbol: "AXISBANK", name: "Axis Bank", basePrice: 1142, yahooTicker: "AXISBANK.NS" },
  { symbol: "KOTAKBANK", name: "Kotak Mahindra Bank", basePrice: 1788, yahooTicker: "KOTAKBANK.NS" },
  { symbol: "ITC", name: "ITC Limited", basePrice: 432, yahooTicker: "ITC.NS" },
  { symbol: "ASIANPAINT", name: "Asian Paints", basePrice: 2840, yahooTicker: "ASIANPAINT.NS" },
  { symbol: "BHARTIARTL", name: "Bharti Airtel", basePrice: 1620, yahooTicker: "BHARTIARTL.NS" },
  { symbol: "HINDUNILVR", name: "Hindustan Unilever", basePrice: 2480, yahooTicker: "HINDUNILVR.NS" },
  { symbol: "BAJAJFINSV", name: "Bajaj Finserv", basePrice: 1720, yahooTicker: "BAJAJFINSV.NS" },
  { symbol: "NESTLEIND", name: "Nestle India", basePrice: 2380, yahooTicker: "NESTLEIND.NS" },
  { symbol: "TITAN", name: "Titan Company", basePrice: 3340, yahooTicker: "TITAN.NS" },
  { symbol: "ULTRACEMCO", name: "UltraTech Cement", basePrice: 11200, yahooTicker: "ULTRACEMCO.NS" },
  { symbol: "M&M", name: "Mahindra & Mahindra", basePrice: 2950, yahooTicker: "M&M.NS" },
  { symbol: "NTPC", name: "NTPC Limited", basePrice: 365, yahooTicker: "NTPC.NS" },
  { symbol: "POWERGRID", name: "Power Grid Corporation of India", basePrice: 322, yahooTicker: "POWERGRID.NS" },
  { symbol: "ONGC", name: "Oil & Natural Gas Corporation", basePrice: 268, yahooTicker: "ONGC.NS" },
  { symbol: "COALINDIA", name: "Coal India", basePrice: 412, yahooTicker: "COALINDIA.NS" },
  { symbol: "TATASTEEL", name: "Tata Steel", basePrice: 168, yahooTicker: "TATASTEEL.NS" },
  { symbol: "JSWSTEEL", name: "JSW Steel", basePrice: 945, yahooTicker: "JSWSTEEL.NS" },
  { symbol: "HINDALCO", name: "Hindalco Industries", basePrice: 645, yahooTicker: "HINDALCO.NS" },
  { symbol: "GRASIM", name: "Grasim Industries", basePrice: 2520, yahooTicker: "GRASIM.NS" },
  { symbol: "ADANIPORTS", name: "Adani Ports & SEZ", basePrice: 1380, yahooTicker: "ADANIPORTS.NS" },
  { symbol: "ADANIPOWER", name: "Adani Power", basePrice: 615, yahooTicker: "ADANIPOWER.NS" },
  { symbol: "DRREDDY", name: "Dr. Reddy's Laboratories", basePrice: 1265, yahooTicker: "DRREDDY.NS" },
  { symbol: "CIPLA", name: "Cipla", basePrice: 1480, yahooTicker: "CIPLA.NS" },
  { symbol: "DIVISLAB", name: "Divi's Laboratories", basePrice: 5980, yahooTicker: "DIVISLAB.NS" },
  { symbol: "APOLLOHOSP", name: "Apollo Hospitals", basePrice: 6850, yahooTicker: "APOLLOHOSP.NS" },
  { symbol: "BRITANNIA", name: "Britannia Industries", basePrice: 5120, yahooTicker: "BRITANNIA.NS" },
  { symbol: "TATACONSUM", name: "Tata Consumer Products", basePrice: 1085, yahooTicker: "TATACONSUM.NS" },
  { symbol: "EICHERMOT", name: "Eicher Motors", basePrice: 4720, yahooTicker: "EICHERMOT.NS" },
  { symbol: "HEROMOTOCO", name: "Hero MotoCorp", basePrice: 4380, yahooTicker: "HEROMOTOCO.NS" },
  { symbol: "BAJAJ-AUTO", name: "Bajaj Auto", basePrice: 9150, yahooTicker: "BAJAJ-AUTO.NS" },
  { symbol: "TVSMOTOR", name: "TVS Motor Company", basePrice: 2450, yahooTicker: "TVSMOTOR.NS" },
  { symbol: "INDUSINDBK", name: "IndusInd Bank", basePrice: 985, yahooTicker: "INDUSINDBK.NS" },
  { symbol: "BANKBARODA", name: "Bank of Baroda", basePrice: 245, yahooTicker: "BANKBARODA.NS" },
  { symbol: "PNB", name: "Punjab National Bank", basePrice: 102, yahooTicker: "PNB.NS" },
  { symbol: "CANBK", name: "Canara Bank", basePrice: 108, yahooTicker: "CANBK.NS" },
  { symbol: "IDFCFIRSTB", name: "IDFC First Bank", basePrice: 72, yahooTicker: "IDFCFIRSTB.NS" },
  { symbol: "SHRIRAMFIN", name: "Shriram Finance", basePrice: 3150, yahooTicker: "SHRIRAMFIN.NS" },
  { symbol: "CHOLAFIN", name: "Cholamandalam Investment & Finance", basePrice: 1480, yahooTicker: "CHOLAFIN.NS" },
  { symbol: "SBILIFE", name: "SBI Life Insurance", basePrice: 1620, yahooTicker: "SBILIFE.NS" },
  { symbol: "HDFCLIFE", name: "HDFC Life Insurance", basePrice: 685, yahooTicker: "HDFCLIFE.NS" },
  { symbol: "ICICIPRULI", name: "ICICI Prudential Life Insurance", basePrice: 645, yahooTicker: "ICICIPRULI.NS" },
  { symbol: "ICICIGI", name: "ICICI Lombard General Insurance", basePrice: 1820, yahooTicker: "ICICIGI.NS" },
  { symbol: "BAJAJHLDNG", name: "Bajaj Holdings & Investment", basePrice: 9850, yahooTicker: "BAJAJHLDNG.NS" },
  { symbol: "PIDILITIND", name: "Pidilite Industries", basePrice: 2980, yahooTicker: "PIDILITIND.NS" },
  { symbol: "DABUR", name: "Dabur India", basePrice: 545, yahooTicker: "DABUR.NS" },
  { symbol: "GODREJCP", name: "Godrej Consumer Products", basePrice: 1280, yahooTicker: "GODREJCP.NS" },
  { symbol: "MARICO", name: "Marico Limited", basePrice: 685, yahooTicker: "MARICO.NS" },
  { symbol: "COLPAL", name: "Colgate-Palmolive (India)", basePrice: 2850, yahooTicker: "COLPAL.NS" },
  { symbol: "PGHH", name: "Procter & Gamble Health & Hygiene", basePrice: 16200, yahooTicker: "PGHH.NS" },
  { symbol: "VBL", name: "Varun Beverages", basePrice: 615, yahooTicker: "VBL.NS" },
  { symbol: "UNITDSPR", name: "United Spirits", basePrice: 1480, yahooTicker: "UNITDSPR.NS" },
  { symbol: "HAVELLS", name: "Havells India", basePrice: 1620, yahooTicker: "HAVELLS.NS" },
  { symbol: "VOLTAS", name: "Voltas Limited", basePrice: 1480, yahooTicker: "VOLTAS.NS" },
  { symbol: "SIEMENS", name: "Siemens Limited", basePrice: 6850, yahooTicker: "SIEMENS.NS" },
  { symbol: "ABB", name: "ABB India", basePrice: 6750, yahooTicker: "ABB.NS" },
  { symbol: "BHEL", name: "Bharat Heavy Electricals", basePrice: 285, yahooTicker: "BHEL.NS" },
  { symbol: "BEL", name: "Bharat Electronics", basePrice: 312, yahooTicker: "BEL.NS" },
  { symbol: "HAL", name: "Hindustan Aeronautics", basePrice: 4850, yahooTicker: "HAL.NS" },
  { symbol: "GAIL", name: "GAIL (India) Limited", basePrice: 215, yahooTicker: "GAIL.NS" },
  { symbol: "IOC", name: "Indian Oil Corporation", basePrice: 168, yahooTicker: "IOC.NS" },
  { symbol: "BPCL", name: "Bharat Petroleum Corporation", basePrice: 312, yahooTicker: "BPCL.NS" },
  { symbol: "PETRONET", name: "Petronet LNG", basePrice: 312, yahooTicker: "PETRONET.NS" },
  { symbol: "TORNTPHARM", name: "Torrent Pharmaceuticals", basePrice: 3280, yahooTicker: "TORNTPHARM.NS" },
  { symbol: "LUPIN", name: "Lupin Limited", basePrice: 2150, yahooTicker: "LUPIN.NS" },
  { symbol: "AUROPHARMA", name: "Aurobindo Pharma", basePrice: 1320, yahooTicker: "AUROPHARMA.NS" },
  { symbol: "ZYDUSLIFE", name: "Zydus Lifesciences", basePrice: 985, yahooTicker: "ZYDUSLIFE.NS" },
  { symbol: "BIOCON", name: "Biocon Limited", basePrice: 365, yahooTicker: "BIOCON.NS" },
  { symbol: "ALKEM", name: "Alkem Laboratories", basePrice: 5680, yahooTicker: "ALKEM.NS" },
  { symbol: "ABBOTINDIA", name: "Abbott India", basePrice: 31500, yahooTicker: "ABBOTINDIA.NS" },
  { symbol: "PIIND", name: "PI Industries", basePrice: 4150, yahooTicker: "PIIND.NS" },
  { symbol: "UPL", name: "UPL Limited", basePrice: 565, yahooTicker: "UPL.NS" },
  { symbol: "SRF", name: "SRF Limited", basePrice: 2480, yahooTicker: "SRF.NS" },
  { symbol: "DEEPAKNTR", name: "Deepak Nitrite", basePrice: 2380, yahooTicker: "DEEPAKNTR.NS" },
  { symbol: "NAUKRI", name: "Info Edge (India)", basePrice: 7250, yahooTicker: "NAUKRI.NS" },
  { symbol: "INDIGO", name: "InterGlobe Aviation", basePrice: 4380, yahooTicker: "INDIGO.NS" },
  { symbol: "IRCTC", name: "Indian Railway Catering & Tourism", basePrice: 985, yahooTicker: "IRCTC.NS" },
  { symbol: "ETERNAL", name: "Eternal (formerly Zomato)", basePrice: 285, yahooTicker: "ETERNAL.NS" },
  { symbol: "NYKAA", name: "FSN E-Commerce Ventures (Nykaa)", basePrice: 185, yahooTicker: "NYKAA.NS" },
  { symbol: "PAYTM", name: "One97 Communications (Paytm)", basePrice: 985, yahooTicker: "PAYTM.NS" },
  { symbol: "POLICYBZR", name: "PB Fintech (Policybazaar)", basePrice: 1680, yahooTicker: "POLICYBZR.NS" },
  { symbol: "DMART", name: "Avenue Supermarts", basePrice: 4150, yahooTicker: "DMART.NS" },
  { symbol: "TRENT", name: "Trent Limited", basePrice: 6850, yahooTicker: "TRENT.NS" },
  { symbol: "PAGEIND", name: "Page Industries", basePrice: 42500, yahooTicker: "PAGEIND.NS" },
  { symbol: "BERGEPAINT", name: "Berger Paints India", basePrice: 615, yahooTicker: "BERGEPAINT.NS" },
  { symbol: "AMBUJACEM", name: "Ambuja Cements", basePrice: 685, yahooTicker: "AMBUJACEM.NS" },
  { symbol: "SHREECEM", name: "Shree Cement", basePrice: 28500, yahooTicker: "SHREECEM.NS" },
  { symbol: "BORORENEW", name: "Borosil Renewables", basePrice: 480, yahooTicker: "BORORENEW.NS" },
  { symbol: "IFCI", name: "IFCI Limited", basePrice: 58, yahooTicker: "IFCI.NS" },
  { symbol: "DLF", name: "DLF Limited", basePrice: 785, yahooTicker: "DLF.NS" },
  { symbol: "APOLLOTYRE", name: "Apollo Tyres", basePrice: 480, yahooTicker: "APOLLOTYRE.NS" },
  { symbol: "VEDL", name: "Vedanta Limited", basePrice: 485, yahooTicker: "VEDL.NS" },

  // --- Nifty 200 constituents added to the data universe -------------------------
  // Membership snapshot: 30 Nov 2026. Nifty indices rebalance semi-annually; verify
  // the official constituent file before treating this list as current. These 1000
  // basePrice values are simulation seeds only; live quotes replace them when available.
  { symbol: "360ONE", name: "360 ONE WAM", basePrice: 1000, yahooTicker: "360ONE.NS" },
  { symbol: "APLAPOLLO", name: "APL Apollo Tubes", basePrice: 1000, yahooTicker: "APLAPOLLO.NS" },
  { symbol: "AUBANK", name: "AU Small Finance Bank", basePrice: 1000, yahooTicker: "AUBANK.NS" },
  { symbol: "ADANIENSOL", name: "Adani Energy Solutions", basePrice: 1000, yahooTicker: "ADANIENSOL.NS" },
  { symbol: "ADANIGREEN", name: "Adani Green Energy", basePrice: 1000, yahooTicker: "ADANIGREEN.NS" },
  { symbol: "ATGL", name: "Adani Total Gas", basePrice: 1000, yahooTicker: "ATGL.NS" },
  { symbol: "ABCAPITAL", name: "Aditya Birla Capital", basePrice: 1000, yahooTicker: "ABCAPITAL.NS" },
  { symbol: "APARINDS", name: "Apar Industries", basePrice: 1000, yahooTicker: "APARINDS.NS" },
  { symbol: "ASHOKLEY", name: "Ashok Leyland", basePrice: 1000, yahooTicker: "ASHOKLEY.NS" },
  { symbol: "ASTRAL", name: "Astral Limited", basePrice: 1000, yahooTicker: "ASTRAL.NS" },
  { symbol: "BANKINDIA", name: "Bank of India", basePrice: 1000, yahooTicker: "BANKINDIA.NS" },
  { symbol: "BDL", name: "Bharat Dynamics", basePrice: 1000, yahooTicker: "BDL.NS" },
  { symbol: "BHARATFORG", name: "Bharat Forge", basePrice: 1000, yahooTicker: "BHARATFORG.NS" },
  { symbol: "BLUESTARCO", name: "Blue Star", basePrice: 1000, yahooTicker: "BLUESTARCO.NS" },
  { symbol: "BOSCHLTD", name: "Bosch Limited", basePrice: 1000, yahooTicker: "BOSCHLTD.NS" },
  { symbol: "BSE", name: "BSE Limited", basePrice: 1000, yahooTicker: "BSE.NS" },
  { symbol: "CGPOWER", name: "CG Power and Industrial Solutions", basePrice: 1000, yahooTicker: "CGPOWER.NS" },
  { symbol: "COCHINSHIP", name: "Cochin Shipyard", basePrice: 1000, yahooTicker: "COCHINSHIP.NS" },
  { symbol: "COFORGE", name: "Coforge", basePrice: 1000, yahooTicker: "COFORGE.NS" },
  { symbol: "CONCOR", name: "Container Corporation of India", basePrice: 1000, yahooTicker: "CONCOR.NS" },
  { symbol: "CUMMINSIND", name: "Cummins India", basePrice: 1000, yahooTicker: "CUMMINSIND.NS" },
  { symbol: "DIXON", name: "Dixon Technologies", basePrice: 1000, yahooTicker: "DIXON.NS" },
  { symbol: "ENRIN", name: "Exide Energy Solutions", basePrice: 1000, yahooTicker: "ENRIN.NS" },
  { symbol: "EXIDEIND", name: "Exide Industries", basePrice: 1000, yahooTicker: "EXIDEIND.NS" },
  { symbol: "FEDERALBNK", name: "Federal Bank", basePrice: 1000, yahooTicker: "FEDERALBNK.NS" },
  { symbol: "FORTIS", name: "Fortis Healthcare", basePrice: 1000, yahooTicker: "FORTIS.NS" },
  { symbol: "GLENMARK", name: "Glenmark Pharmaceuticals", basePrice: 1000, yahooTicker: "GLENMARK.NS" },
  { symbol: "GMRAIRPORT", name: "GMR Airports", basePrice: 1000, yahooTicker: "GMRAIRPORT.NS" },
  { symbol: "GODFRYPHLP", name: "Godfrey Phillips India", basePrice: 1000, yahooTicker: "GODFRYPHLP.NS" },
  { symbol: "GODREJPROP", name: "Godrej Properties", basePrice: 1000, yahooTicker: "GODREJPROP.NS" },
  { symbol: "GROWW", name: "Groww", basePrice: 1000, yahooTicker: "GROWW.NS" },
  { symbol: "GVT&D", name: "GE Vernova T&D India", basePrice: 1000, yahooTicker: "GVT&D.NS" },
  { symbol: "HDFCAMC", name: "HDFC Asset Management", basePrice: 1000, yahooTicker: "HDFCAMC.NS" },
  { symbol: "HINDCOPPER", name: "Hindustan Copper", basePrice: 1000, yahooTicker: "HINDCOPPER.NS" },
  { symbol: "HINDPETRO", name: "Hindustan Petroleum", basePrice: 1000, yahooTicker: "HINDPETRO.NS" },
  { symbol: "HINDZINC", name: "Hindustan Zinc", basePrice: 1000, yahooTicker: "HINDZINC.NS" },
  { symbol: "HYUNDAI", name: "Hyundai Motor India", basePrice: 1000, yahooTicker: "HYUNDAI.NS" },
  { symbol: "ICICIAMC", name: "ICICI Prudential AMC", basePrice: 1000, yahooTicker: "ICICIAMC.NS" },
  { symbol: "IDEA", name: "Vodafone Idea", basePrice: 1000, yahooTicker: "IDEA.NS" },
  { symbol: "INDHOTEL", name: "The Indian Hotels Company", basePrice: 1000, yahooTicker: "INDHOTEL.NS" },
  { symbol: "INDIANB", name: "Indian Bank", basePrice: 1000, yahooTicker: "INDIANB.NS" },
  { symbol: "INDUSTOWER", name: "Indus Towers", basePrice: 1000, yahooTicker: "INDUSTOWER.NS" },
  { symbol: "IREDA", name: "Indian Renewable Energy Development Agency", basePrice: 1000, yahooTicker: "IREDA.NS" },
  { symbol: "IRFC", name: "Irfc", basePrice: 1000, yahooTicker: "IRFC.NS" },
  { symbol: "JINDALSTEL", name: "Jindal Steel", basePrice: 1000, yahooTicker: "JINDALSTEL.NS" },
  { symbol: "JIOFIN", name: "Jio Financial Services", basePrice: 1000, yahooTicker: "JIOFIN.NS" },
  { symbol: "JSWENERGY", name: "JSW Energy", basePrice: 1000, yahooTicker: "JSWENERGY.NS" },
  { symbol: "JUBLFOOD", name: "Jubilant FoodWorks", basePrice: 1000, yahooTicker: "JUBLFOOD.NS" },
  { symbol: "KALYANKJIL", name: "Kalyan Jewellers", basePrice: 1000, yahooTicker: "KALYANKJIL.NS" },
  { symbol: "KEI", name: "KEI Industries", basePrice: 1000, yahooTicker: "KEI.NS" },
  { symbol: "LAURUSLABS", name: "Laurus Labs", basePrice: 1000, yahooTicker: "LAURUSLABS.NS" },
  { symbol: "LENSKART", name: "Lenskart Solutions", basePrice: 1000, yahooTicker: "LENSKART.NS" },
  { symbol: "LGEINDIA", name: "LG Electronics India", basePrice: 1000, yahooTicker: "LGEINDIA.NS" },
  { symbol: "LICHSGFIN", name: "LIC Housing Finance", basePrice: 1000, yahooTicker: "LICHSGFIN.NS" },
  { symbol: "LICI", name: "Life Insurance Corporation of India", basePrice: 1000, yahooTicker: "LICI.NS" },
  { symbol: "LODHA", name: "Macrotech Developers", basePrice: 1000, yahooTicker: "LODHA.NS" },
  { symbol: "LTF", name: "L&T Finance", basePrice: 1000, yahooTicker: "LTF.NS" },
  { symbol: "LTM", name: "LTIMindtree", basePrice: 1000, yahooTicker: "LTM.NS" },
  { symbol: "M&MFIN", name: "Mahindra & Mahindra Financial Services", basePrice: 1000, yahooTicker: "M&MFIN.NS" },
  { symbol: "MAHABANK", name: "Bank of Maharashtra", basePrice: 1000, yahooTicker: "MAHABANK.NS" },
  { symbol: "MANKIND", name: "Mankind Pharma", basePrice: 1000, yahooTicker: "MANKIND.NS" },
  { symbol: "MAXHEALTH", name: "Max Healthcare Institute", basePrice: 1000, yahooTicker: "MAXHEALTH.NS" },
  { symbol: "MAZDOCK", name: "Mazagon Dock Shipbuilders", basePrice: 1000, yahooTicker: "MAZDOCK.NS" },
  { symbol: "MCX", name: "Multi Commodity Exchange of India", basePrice: 1000, yahooTicker: "MCX.NS" },
  { symbol: "MEESHO", name: "Meesho", basePrice: 1000, yahooTicker: "MEESHO.NS" },
  { symbol: "MFSL", name: "Max Financial Services", basePrice: 1000, yahooTicker: "MFSL.NS" },
  { symbol: "MOTHERSON", name: "Samvardhana Motherson International", basePrice: 1000, yahooTicker: "MOTHERSON.NS" },
  { symbol: "MOTILALOFS", name: "Motilal Oswal Financial Services", basePrice: 1000, yahooTicker: "MOTILALOFS.NS" },
  { symbol: "MPHASIS", name: "Mphasis", basePrice: 1000, yahooTicker: "MPHASIS.NS" },
  { symbol: "MRF", name: "MRF Limited", basePrice: 1000, yahooTicker: "MRF.NS" },
  { symbol: "MUTHOOTFIN", name: "Muthoot Finance", basePrice: 1000, yahooTicker: "MUTHOOTFIN.NS" },
  { symbol: "NATIONALUM", name: "National Aluminium Company", basePrice: 1000, yahooTicker: "NATIONALUM.NS" },
  { symbol: "NHPC", name: "NHPC Limited", basePrice: 1000, yahooTicker: "NHPC.NS" },
  { symbol: "NLCINDIA", name: "NLC India", basePrice: 1000, yahooTicker: "NLCINDIA.NS" },
  { symbol: "NMDC", name: "Nmdc", basePrice: 1000, yahooTicker: "NMDC.NS" },
  { symbol: "OBEROIRLTY", name: "Oberoi Realty", basePrice: 1000, yahooTicker: "OBEROIRLTY.NS" },
  { symbol: "OFSS", name: "Oracle Financial Services Software", basePrice: 1000, yahooTicker: "OFSS.NS" },
  { symbol: "OIL", name: "Oil India", basePrice: 1000, yahooTicker: "OIL.NS" },
  { symbol: "PATANJALI", name: "Patanjali Foods", basePrice: 1000, yahooTicker: "PATANJALI.NS" },
  { symbol: "PERSISTENT", name: "Persistent Systems", basePrice: 1000, yahooTicker: "PERSISTENT.NS" },
  { symbol: "PFC", name: "Power Finance Corporation", basePrice: 1000, yahooTicker: "PFC.NS" },
  { symbol: "PHOENIXLTD", name: "The Phoenix Mills", basePrice: 1000, yahooTicker: "PHOENIXLTD.NS" },
  { symbol: "POLYCAB", name: "Polycab India", basePrice: 1000, yahooTicker: "POLYCAB.NS" },
  { symbol: "POWERINDIA", name: "Hitachi Energy India", basePrice: 1000, yahooTicker: "POWERINDIA.NS" },
  { symbol: "PREMIERENE", name: "Premier Energies", basePrice: 1000, yahooTicker: "PREMIERENE.NS" },
  { symbol: "PRESTIGE", name: "Prestige Estates Projects", basePrice: 1000, yahooTicker: "PRESTIGE.NS" },
  { symbol: "RADICO", name: "Radico Khaitan", basePrice: 1000, yahooTicker: "RADICO.NS" },
  { symbol: "RECLTD", name: "REC Limited", basePrice: 1000, yahooTicker: "RECLTD.NS" },
  { symbol: "RVNL", name: "Rail Vikas Nigam", basePrice: 1000, yahooTicker: "RVNL.NS" },
  { symbol: "SAIL", name: "Steel Authority of India", basePrice: 1000, yahooTicker: "SAIL.NS" },
  { symbol: "SBICARD", name: "SBI Cards and Payment Services", basePrice: 1000, yahooTicker: "SBICARD.NS" },
  { symbol: "SOLARINDS", name: "Solar Industries India", basePrice: 1000, yahooTicker: "SOLARINDS.NS" },
  { symbol: "SUPREMEIND", name: "Supreme Industries", basePrice: 1000, yahooTicker: "SUPREMEIND.NS" },
  { symbol: "SUZLON", name: "Suzlon Energy", basePrice: 1000, yahooTicker: "SUZLON.NS" },
  { symbol: "SWIGGY", name: "Swiggy", basePrice: 1000, yahooTicker: "SWIGGY.NS" },
  { symbol: "TATACAP", name: "Tata Capital", basePrice: 1000, yahooTicker: "TATACAP.NS" },
  { symbol: "TATACOMM", name: "Tata Communications", basePrice: 1000, yahooTicker: "TATACOMM.NS" },
  { symbol: "TATAPOWER", name: "Tata Power", basePrice: 1000, yahooTicker: "TATAPOWER.NS" },
  { symbol: "TECHM", name: "Tech Mahindra", basePrice: 1000, yahooTicker: "TECHM.NS" },
  { symbol: "TIINDIA", name: "Tube Investments of India", basePrice: 1000, yahooTicker: "TIINDIA.NS" },
  { symbol: "UNIONBANK", name: "Union Bank of India", basePrice: 1000, yahooTicker: "UNIONBANK.NS" },
  { symbol: "VAML", name: "Vedanta Aluminium Metal", basePrice: 1000, yahooTicker: "VAML.NS" },
  { symbol: "VMM", name: "Vishal Mega Mart", basePrice: 1000, yahooTicker: "VMM.NS" },
  { symbol: "WAAREEENER", name: "Waaree Energies", basePrice: 1000, yahooTicker: "WAAREEENER.NS" },
  { symbol: "YESBANK", name: "Yes Bank", basePrice: 1000, yahooTicker: "YESBANK.NS" },

  // --- Nifty 50 + sectoral/thematic indices --------------------------------------
  // Tickers verified directly against live Yahoo Finance pages (not from memory).
  // Note the inconsistent format Yahoo uses: older indices are "^CNXxxx", newer
  // ones (Pvt Bank, Oil & Gas, Consumer Durables, Healthcare) use "NIFTY_xxx.NS".
  { symbol: "NIFTY50", name: "Nifty 50 Index", basePrice: 24500, yahooTicker: "^NSEI", isIndex: true },
  { symbol: "NIFTYBANK", name: "Nifty Bank Index", basePrice: 51500, yahooTicker: "^NSEBANK", isIndex: true },
  { symbol: "NIFTYIT", name: "Nifty IT Index", basePrice: 28000, yahooTicker: "^CNXIT", isIndex: true },
  { symbol: "NIFTYAUTO", name: "Nifty Auto Index", basePrice: 25500, yahooTicker: "^CNXAUTO", isIndex: true },
  { symbol: "NIFTYPHARMA", name: "Nifty Pharma Index", basePrice: 23000, yahooTicker: "^CNXPHARMA", isIndex: true },
  { symbol: "NIFTYFMCG", name: "Nifty FMCG Index", basePrice: 48000, yahooTicker: "^CNXFMCG", isIndex: true },
  { symbol: "NIFTYMETAL", name: "Nifty Metal Index", basePrice: 12000, yahooTicker: "^CNXMETAL", isIndex: true },
  { symbol: "NIFTYENERGY", name: "Nifty Energy Index", basePrice: 38000, yahooTicker: "^CNXENERGY", isIndex: true },
  { symbol: "NIFTYFINSERV", name: "Nifty Financial Services Index", basePrice: 23500, yahooTicker: "^CNXFIN", isIndex: true },
  { symbol: "NIFTYREALTY", name: "Nifty Realty Index", basePrice: 750, yahooTicker: "^CNXREALTY", isIndex: true },
  { symbol: "NIFTYMEDIA", name: "Nifty Media Index", basePrice: 1800, yahooTicker: "^CNXMEDIA", isIndex: true },
  { symbol: "NIFTYINFRA", name: "Nifty Infrastructure Index", basePrice: 9200, yahooTicker: "^CNXINFRA", isIndex: true },
  { symbol: "NIFTYPSUBANK", name: "Nifty PSU Bank Index", basePrice: 8100, yahooTicker: "^CNXPSUBANK", isIndex: true },
  { symbol: "NIFTYPVTBANK", name: "Nifty Private Bank Index", basePrice: 25500, yahooTicker: "NIFTY_PVT_BANK.NS", isIndex: true },
  { symbol: "NIFTYCOMMODITIES", name: "Nifty Commodities Index", basePrice: 10000, yahooTicker: "^CNXCMDT", isIndex: true },
  { symbol: "NIFTYCONSUMPTION", name: "Nifty Consumption Index", basePrice: 11000, yahooTicker: "^CNXCONSUM", isIndex: true },
  { symbol: "NIFTYOILGAS", name: "Nifty Oil & Gas Index", basePrice: 11000, yahooTicker: "NIFTY_OIL_AND_GAS.NS", isIndex: true },
  { symbol: "NIFTYCONSRDURBL", name: "Nifty Consumer Durables Index", basePrice: 34500, yahooTicker: "NIFTY_CONSR_DURBL.NS", isIndex: true },
  { symbol: "NIFTYHEALTHCARE", name: "Nifty Healthcare Index", basePrice: 14700, yahooTicker: "NIFTY_HEALTHCARE.NS", isIndex: true },
];

// NSE opens 9:15am IST = 03:45 UTC. Offsets are from UTC midnight (the day cursor below is UTC).
const SESSION_START_SECONDS_FROM_MIDNIGHT = 3 * 3600 + 45 * 60;
const DAY_SECONDS = 86400;


function buildSessionTimestamps(granularity: Granularity, count: number): number[] {
  const cfg = GRANULARITIES[granularity];
  const candleSeconds = cfg.candleMinutes * 60;

  // Build the within-day session offsets once (same for every stock and every call)
  const SESSION_OFFSETS: number[] = [];
  for (let i = 0; i < cfg.candlesPerDay; i++) {
    SESSION_OFFSETS.push(SESSION_START_SECONDS_FROM_MIDNIGHT + i * candleSeconds);
  }

  const timestamps: number[] = [];
  const dayCursor = new Date();
  dayCursor.setUTCHours(0, 0, 0, 0);
  let dayStartSec = Math.floor(dayCursor.getTime() / 1000);

  while (timestamps.length < count) {
    const dayOfWeek = dayCursor.getUTCDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      for (let i = cfg.candlesPerDay - 1; i >= 0 && timestamps.length < count; i--) {
        timestamps.push(dayStartSec + SESSION_OFFSETS[i]);
      }
    }
    dayStartSec -= DAY_SECONDS;
    dayCursor.setUTCDate(dayCursor.getUTCDate() - 1); // avoids re-creating Date objects: just subtract one day
  }
  timestamps.reverse();
  return timestamps;
}

// simple seeded PRNG so charts are stable across renders within a session
function seededRandom(seed: number) {
  let s = seed;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

function seedFromKey(key: string) {
  return key.split("").reduce((a, c) => a + c.charCodeAt(0), 0) || 1;
}

/**
 * Generates `count` candles at the given granularity (default: enough to
 * cover that granularity's configured history depth -- see lib/granularity.ts).
 * Volatility and drift per candle scale with the granularity's configured
 * fractions, since a 5-minute bar naturally moves much less than an hourly one.
 */
export function generateCandles(
  seedKey: string,
  basePrice: number,
  granularity: Granularity = "1h",
  count?: number
): Candle[] {
  const cfg = GRANULARITIES[granularity];
  const candleCount = count ?? tradingDaysToCandles(granularity, cfg.historyTradingDays);
  const seed = seedFromKey(seedKey);
  const rand = seededRandom(seed);
  const candles: Candle[] = [];
  let price = basePrice * 0.94;
  const timestamps = buildSessionTimestamps(granularity, candleCount);

  // gentle trend bias per symbol so charts don't all look identical
  const trendBias = (seed % 7) - 3; // -3..3
  const volBase = basePrice * cfg.mockVolFraction;
  const driftPerCandle = trendBias * cfg.mockDriftFraction * basePrice;
  // Same rough daily volume as the original hourly version (~40k-340k/day),
  // split evenly across however many candles make up one trading day.
  const dailyVolume = 240000 + rand() * 1_800_000;
  const baseVolumePerCandle = dailyVolume / cfg.candlesPerDay;

  for (let i = 0; i < timestamps.length; i++) {
    const noise = (rand() - 0.5) * volBase;
    const open = price;
    const close = Math.max(open + driftPerCandle + noise, basePrice * 0.5);
    const high = Math.max(open, close) + rand() * volBase * 0.6;
    const low = Math.min(open, close) - rand() * volBase * 0.6;
    const volume = Math.max(500, Math.floor(baseVolumePerCandle * (0.5 + rand())));

    candles.push({
      time: timestamps[i],
      open: round2(open),
      high: round2(high),
      low: round2(low),
      close: round2(close),
      volume,
    });
    price = close;
  }
  return candles;
}

export function round2(n: number) {
  return Math.round(n * 100) / 100;
}

const _cache = new Map<Granularity, Stock[]>();

export function getUniverse(granularity: Granularity = "1h"): Stock[] {
  const cached = _cache.get(granularity);
  if (cached) return cached;
  const universe = UNIVERSE.map((u) => {
    const candles = generateCandles(u.symbol, u.basePrice, granularity);
    const last = candles[candles.length - 1];
    const changePct = changeVsPreviousSession(candles, last.close);
    return {
      symbol: u.symbol,
      name: u.name,
      exchange: "NSE",
      ltp: last.close,
      changePct,
      candles,
      granularity,
      dataSource: "mock",
      provider: "Simulated",
      isIndex: u.isIndex,
    } as Stock;
  });
  _cache.set(granularity, universe);
  return universe;
}

export function getStock(symbol: string, granularity: Granularity = "1h"): Stock | undefined {
  return getUniverse(granularity).find((s) => s.symbol === symbol);
}
