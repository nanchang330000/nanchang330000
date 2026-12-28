package content

import (
	"encoding/json"
	"fmt"
	"hash/fnv"
	"math"
	"os"
	"regexp"
	"sort"
)

// Pack mirrors content/content.json. Positions are world metres in the
// schematic 6x6 km core frame (x east, z south).
type Pack struct {
	SchemaVersion   int                 `json:"schema_version"`
	ContentVersion  string              `json:"content_version"`
	Landmarks       []Landmark          `json:"landmarks"`
	Crossings       []Crossing          `json:"crossings"`
	Stamps          []Stamp             `json:"stamps"`
	Metro           Metro               `json:"metro"`
	Streets         []Street            `json:"streets"`
	Foods           []Food              `json:"foods"`
	Uniforms        []Uniform           `json:"uniforms"`
	Voices          []Voice             `json:"voices"`
	Vehicles        []Vehicle           `json:"vehicles"`
	Apartments      []Apartment         `json:"apartments"`
	Quests          []Quest             `json:"quests"`
	LandmarkTasks   []LandmarkTask      `json:"landmark_tasks"`
	Minigames       map[string]Minigame `json:"minigames"`
	Events          []Event             `json:"events"`
	DignityZones    []DignityZone       `json:"dignity_zones"`
	DignityContent  []DignityContent    `json:"dignity_content"`
	Shop            []ShopItem          `json:"shop"`
	Titles          []Title             `json:"titles"`
	Economy         Economy             `json:"economy"`
	EarlyStalls     []EarlyStall        `json:"early_stalls"`
	NightMarkets    []NightMarket       `json:"night_markets"`
	ExtraPOIs       []ExtraPOI          `json:"extra_pois"`
	Cruises         []Cruise            `json:"cruises"`
	TourismPasses   []TourismPass       `json:"tourism_passes"`
	MerchantCoupons []MerchantCoupon    `json:"merchant_coupons"`
	SuburbanRoutes  []SuburbanRoute     `json:"suburban_routes"`
	FishingSpots    []FishingSpot       `json:"fishing_spots"`
	RiddleSpots     []RiddleSpot        `json:"riddle_spots"`
	Journal         JournalConfig       `json:"journal"`
	Attribution     map[string]string   `json:"attribution"`
}

// JournalConfig drives 洪城手记: one-time coin reward per discovered spot and
// the titles unlocked at discovery milestones.
type JournalConfig struct {
	Reward     int                `json:"reward"`
	Milestones []JournalMilestone `json:"milestones"`
}

type JournalMilestone struct {
	Count   int    `json:"count,omitempty"`
	All     bool   `json:"all,omitempty"`
	TitleID string `json:"title_id"`
}

type Pos struct {
	X float64 `json:"x"`
	Z float64 `json:"z"`
}

type Landmark struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Side        string   `json:"side"`
	Level       string   `json:"level"`
	Pos         Pos      `json:"pos"`
	RadiusM     float64  `json:"radius_m"`
	Interaction string   `json:"interaction,omitempty"`
	PoiText     string   `json:"poi_text"`
	Tags        []string `json:"tags"`
}

type Trigger struct {
	X1        float64 `json:"x1"`
	Z1        float64 `json:"z1"`
	X2        float64 `json:"x2"`
	Z2        float64 `json:"z2"`
	HalfWidth float64 `json:"half_width"`
}

type Crossing struct {
	ID      string  `json:"id"`
	Name    string  `json:"name"`
	Kind    string  `json:"kind"`
	StampID string  `json:"stamp_id"`
	Trigger Trigger `json:"trigger"`
}

type Stamp struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Category      string `json:"category"`
	Grant         string `json:"grant"`
	Reward        int    `json:"reward"`
	Description   string `json:"description"`
	UnlockedInMVP bool   `json:"unlocked_in_mvp"`
}

type Metro struct {
	Lines            []MetroLine    `json:"lines"`
	Stations         []Station      `json:"stations"`
	RideableSegments []MetroSegment `json:"rideable_segments"`
}

type MetroLine struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Color string `json:"color"`
}

type Station struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Line     string `json:"line"`
	Pos      Pos    `json:"pos"`
	Rideable bool   `json:"rideable"`
	Intro    string `json:"intro"`
}

type MetroSegment struct {
	From      string `json:"from"`
	To        string `json:"to"`
	DurationS int    `json:"duration_s"`
	AudioID   string `json:"audio_id"`
	Subtitle  string `json:"subtitle"`
}

type Street struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Pos     Pos      `json:"pos"`
	Intro   string   `json:"intro"`
	FoodIDs []string `json:"food_ids"`
}

type Food struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Pos   Pos    `json:"pos"`
	Intro string `json:"intro"`
}

type Uniform struct {
	ID             string   `json:"id"`
	SchoolName     string   `json:"school_name"`
	Palette        []string `json:"palette"`
	Pattern        string   `json:"pattern"`
	IsDefaultOwned bool     `json:"is_default_owned"`
}

type Voice struct {
	ID         string `json:"id"`
	Category   string `json:"category"`
	Subtitle   string `json:"subtitle"`
	Meaning    string `json:"meaning"`
	ReviewedBy string `json:"reviewed_by"`
}

type Vehicle struct {
	ID             string  `json:"id"`
	Name           string  `json:"name"`
	Price          int     `json:"price"`
	MaxSpeedKmh    float64 `json:"max_speed_kmh"`
	Kind           string  `json:"kind"`
	IsDefaultOwned bool    `json:"is_default_owned"`
}

type Apartment struct {
	ID             string `json:"id"`
	Name           string `json:"name"`
	Price          int    `json:"price"`
	Spawn          Spawn  `json:"spawn"`
	IsDefaultOwned bool   `json:"is_default_owned"`
}

type Spawn struct {
	X   float64 `json:"x"`
	Z   float64 `json:"z"`
	Yaw float64 `json:"yaw"`
}

type Quest struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Description string `json:"description"`
	Reward      int    `json:"reward"`
	Order       int    `json:"order"`
	Trigger     string `json:"trigger"`
}

type LandmarkTask struct {
	ID          string     `json:"id"`
	LandmarkID  string     `json:"landmark_id"`
	Type        string     `json:"type"`
	PassCorrect int        `json:"pass_correct"`
	StampID     string     `json:"stamp_id"`
	Questions   []Question `json:"questions"`
}

type Question struct {
	Prompt      string   `json:"prompt"`
	Options     []string `json:"options"`
	AnswerIndex int      `json:"answer_index"`
}

type Minigame struct {
	DurationS           int            `json:"duration_s"`
	StepWindowMs        int            `json:"step_window_ms"`
	SoupWindowMs        int            `json:"soup_window_ms"`
	Steps               []string       `json:"steps"`
	Keys                []string       `json:"keys"`
	Ingredients         []string       `json:"ingredients"`
	CustomerWindowMs    int            `json:"customer_window_ms"`
	Foods               []string       `json:"foods"`
	Attempts            int            `json:"attempts"`
	BiteWindowMs        int            `json:"bite_window_ms"`
	SlotMs              int            `json:"slot_ms"`
	Fish                []FishDef      `json:"fish"`
	RewardBands         [][2]int       `json:"reward_bands"`
	DailyRewardedRounds int            `json:"daily_rewarded_rounds"`
	Hotspot             *HotspotConfig `json:"hotspot,omitempty"`
}

type FishDef struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Rarity string `json:"rarity"`
	Hint   string `json:"hint,omitempty"`
}

type FishingSlot struct {
	ID    string   `json:"id"`
	Name  string   `json:"name"`
	Intro string   `json:"intro"`
	Fish  []string `json:"fish"`
}

// HotspotConfig marks a daily CST time window in which minigame rewards are
// multiplied, e.g. the night market from 20:00 to 23:00.
type HotspotConfig struct {
	Start      string  `json:"start"`
	End        string  `json:"end"`
	Multiplier float64 `json:"multiplier"`
}

type NightMarket struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	StreetID string `json:"street_id"`
	Pos      Pos    `json:"pos"`
	VoiceID  string `json:"voice_id"`
	Intro    string `json:"intro"`
}

type Event struct {
	ID         string   `json:"id"`
	Name       string   `json:"name"`
	Kind       string   `json:"kind"`
	Days       []string `json:"days"`
	Dates      []string `json:"dates,omitempty"`
	Start      string   `json:"start"`
	DurationS  int      `json:"duration_s"`
	LandmarkID string   `json:"landmark_id"`
	RadiusM    float64  `json:"radius_m"`
	MinStayS   int      `json:"min_stay_s"`
	Reward     int      `json:"reward"`
	Flag       string   `json:"flag"`
}

type DignityZone struct {
	ID            string       `json:"id"`
	Name          string       `json:"name"`
	SpeedLimitMPS float64      `json:"speed_limit_mps"`
	Polygon       [][2]float64 `json:"polygon"`
}

type DignityContent struct {
	ID         string `json:"id"`
	ZoneID     string `json:"zone_id"`
	Title      string `json:"title"`
	Body       string `json:"body"`
	ReviewedBy string `json:"reviewed_by"`
	ReviewedAt string `json:"reviewed_at"`
}

type ShopItem struct {
	ItemID   string `json:"item_id"`
	Kind     string `json:"kind"`
	Price    int    `json:"price"`
	Currency string `json:"currency"`
	Name     string `json:"name"`
}

type Title struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Unlock string `json:"unlock"`
}

type Economy struct {
	Currency     string         `json:"currency"`
	MaxBalance   int            `json:"max_balance"`
	SignupBonus  int            `json:"signup_bonus"`
	TeleportCost int            `json:"teleport_cost"`
	QuestRewards map[string]int `json:"quest_rewards"`
	StampReward  int            `json:"stamp_reward"`
	Minigame     map[string]struct {
		DurationS           int      `json:"duration_s"`
		RewardBands         [][2]int `json:"reward_bands"`
		DailyRewardedRounds int      `json:"daily_rewarded_rounds"`
	} `json:"minigame"`
	AlumniCheckinReward int `json:"alumni_checkin_reward"`
	FountainDaily       struct {
		Reward   int     `json:"reward"`
		RadiusM  float64 `json:"radius_m"`
		MinStayS int     `json:"min_stay_s"`
	} `json:"fountain_daily"`
}

type EarlyStall struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Pos     Pos    `json:"pos"`
	VoiceID string `json:"voice_id"`
}

type ExtraPOI struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Kind    string `json:"kind"`
	Pos     Pos    `json:"pos"`
	PoiText string `json:"poi_text"`
}

type FishingSpot struct {
	ID    string        `json:"id"`
	Name  string        `json:"name"`
	Pos   Pos           `json:"pos"`
	Yaw   float64       `json:"yaw"`
	Intro string        `json:"intro"`
	Slots []FishingSlot `json:"slots,omitempty"`
}

type RiddleSpot struct {
	ID    string  `json:"id"`
	Name  string  `json:"name"`
	Pos   Pos     `json:"pos"`
	Yaw   float64 `json:"yaw"`
	Intro string  `json:"intro"`
}

type Cruise struct {
	ID                string          `json:"id"`
	Name              string          `json:"name"`
	Intro             string          `json:"intro"`
	DailyReward       int             `json:"daily_reward"`
	MinCompleteAfterS int             `json:"min_complete_after_s"`
	Docks             []CruiseDock    `json:"docks"`
	Segments          []CruiseSegment `json:"segments"`
}

type CruiseDock struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Pos        Pos    `json:"pos"`
	LandmarkID string `json:"landmark_id"`
	VoiceID    string `json:"voice_id"`
}

type CruiseSegment struct {
	From      string `json:"from"`
	To        string `json:"to"`
	DurationS int    `json:"duration_s"`
	AudioID   string `json:"audio_id"`
	Subtitle  string `json:"subtitle"`
}

type TourismPass struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Intro   string   `json:"intro"`
	Price   int      `json:"price"`
	Coupons []string `json:"coupons"`
}

type MerchantCoupon struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Merchant string `json:"merchant"`
	Intro    string `json:"intro"`
	Reward   int    `json:"reward"`
}

type SuburbanQuestion struct {
	Prompt      string   `json:"prompt"`
	Options     []string `json:"options"`
	AnswerIndex int      `json:"answer_index"`
}

type SuburbanRoute struct {
	ID          string           `json:"id"`
	Name        string           `json:"name"`
	Destination string           `json:"destination"`
	Intro       string           `json:"intro"`
	ETA         string           `json:"eta"`
	Reward      int              `json:"reward"`
	Question    SuburbanQuestion `json:"question"`
}

var (
	usernameRe  = regexp.MustCompile(`^[A-Za-z0-9_\p{Han}]{3,16}$`)
	nicknameRe  = regexp.MustCompile(`^[A-Za-z0-9\p{Han}]{3,16}$`)
	monthDayRe  = regexp.MustCompile(`^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$`)
	monthLength = [...]int{31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31}
)

func ValidUsername(v string) bool { return usernameRe.MatchString(v) }
func ValidNickname(v string) bool { return nicknameRe.MatchString(v) }

// validMonthDay accepts MM-DD calendar dates, allowing 02-29.
func validMonthDay(s string) bool {
	if !monthDayRe.MatchString(s) {
		return false
	}
	m := int(s[0]-'0')*10 + int(s[1]-'0')
	d := int(s[3]-'0')*10 + int(s[4]-'0')
	return d <= monthLength[m-1]
}

func Load(path string) (*Pack, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read content: %w", err)
	}
	var p Pack
	if err := json.Unmarshal(raw, &p); err != nil {
		return nil, fmt.Errorf("parse content: %w", err)
	}
	if err := p.Validate(); err != nil {
		return nil, err
	}
	return &p, nil
}

// Validate checks IDs, references and review fields the server depends on.
func (p *Pack) Validate() error {
	ids := map[string]bool{}
	add := func(id string) error {
		if id == "" {
			return fmt.Errorf("content: empty id")
		}
		if ids[id] {
			return fmt.Errorf("content: duplicate id %s", id)
		}
		ids[id] = true
		return nil
	}
	for _, x := range p.Landmarks {
		if err := add(x.ID); err != nil {
			return err
		}
	}
	for _, x := range p.Crossings {
		if err := add(x.ID); err != nil {
			return err
		}
	}
	landmarkIDs := map[string]bool{}
	for _, x := range p.Landmarks {
		landmarkIDs[x.ID] = true
	}
	stampIDs := map[string]bool{}
	for _, x := range p.Stamps {
		if err := add(x.ID); err != nil {
			return err
		}
		stampIDs[x.ID] = true
	}
	for _, x := range p.Crossings {
		if !stampIDs[x.StampID] {
			return fmt.Errorf("content: crossing %s references unknown stamp %s", x.ID, x.StampID)
		}
	}
	for _, x := range p.Metro.Stations {
		if err := add(x.ID); err != nil {
			return err
		}
	}
	for _, x := range p.Metro.RideableSegments {
		if !ids[x.From] || !ids[x.To] {
			return fmt.Errorf("content: segment references unknown station")
		}
	}
	groups := [][]string{}
	for _, s := range p.Streets {
		groups = append(groups, []string{s.ID})
	}
	for _, f := range p.Foods {
		groups = append(groups, []string{f.ID})
	}
	for _, u := range p.Uniforms {
		groups = append(groups, []string{u.ID})
	}
	for _, v := range p.Voices {
		groups = append(groups, []string{v.ID})
	}
	for _, v := range p.Vehicles {
		groups = append(groups, []string{v.ID})
	}
	for _, a := range p.Apartments {
		groups = append(groups, []string{a.ID})
	}
	for _, q := range p.Quests {
		groups = append(groups, []string{q.ID})
	}
	for _, e := range p.Events {
		groups = append(groups, []string{e.ID})
		if !landmarkIDs[e.LandmarkID] {
			return fmt.Errorf("content: event %s references unknown landmark", e.ID)
		}
		switch e.Kind {
		case "fountain", "flag", "fireworks":
		default:
			return fmt.Errorf("content: event %s has unknown kind %s", e.ID, e.Kind)
		}
		if len(e.Days)+len(e.Dates) == 0 {
			return fmt.Errorf("content: event %s needs days or dates", e.ID)
		}
		for _, d := range e.Dates {
			if !validMonthDay(d) {
				return fmt.Errorf("content: event %s has invalid date %s", e.ID, d)
			}
		}
	}
	zoneIDs := map[string]bool{}
	for _, z := range p.DignityZones {
		groups = append(groups, []string{z.ID})
		zoneIDs[z.ID] = true
	}
	for _, d := range p.DignityContent {
		groups = append(groups, []string{d.ID})
		if d.ReviewedBy == "" || d.ReviewedAt == "" {
			return fmt.Errorf("content: dignity content %s missing reviewed_by or reviewed_at", d.ID)
		}
		if !zoneIDs[d.ZoneID] {
			return fmt.Errorf("content: dignity content %s references unknown zone", d.ID)
		}
	}
	for _, s := range p.EarlyStalls {
		groups = append(groups, []string{s.ID})
	}
	streetIDs := map[string]bool{}
	for _, s := range p.Streets {
		streetIDs[s.ID] = true
	}
	foodIDs := map[string]bool{}
	for _, f := range p.Foods {
		foodIDs[f.ID] = true
	}
	voiceIDs := map[string]bool{}
	for _, v := range p.Voices {
		voiceIDs[v.ID] = true
	}
	for _, m := range p.NightMarkets {
		groups = append(groups, []string{m.ID})
		if !streetIDs[m.StreetID] {
			return fmt.Errorf("content: night market %s references unknown street %s", m.ID, m.StreetID)
		}
		if m.VoiceID != "" && !voiceIDs[m.VoiceID] {
			return fmt.Errorf("content: night market %s references unknown voice %s", m.ID, m.VoiceID)
		}
	}
	for _, cr := range p.Cruises {
		if err := add(cr.ID); err != nil {
			return err
		}
		if cr.MinCompleteAfterS <= 0 || cr.DailyReward < 0 {
			return fmt.Errorf("content: cruise %s has invalid timing or reward", cr.ID)
		}
		if len(cr.Docks) < 2 || len(cr.Segments) == 0 {
			return fmt.Errorf("content: cruise %s needs at least two docks and one segment", cr.ID)
		}
		dockIDs := map[string]bool{}
		for _, d := range cr.Docks {
			if err := add(d.ID); err != nil {
				return err
			}
			dockIDs[d.ID] = true
			if d.LandmarkID != "" && !landmarkIDs[d.LandmarkID] {
				return fmt.Errorf("content: dock %s references unknown landmark %s", d.ID, d.LandmarkID)
			}
			if d.VoiceID != "" && !voiceIDs[d.VoiceID] {
				return fmt.Errorf("content: dock %s references unknown voice %s", d.ID, d.VoiceID)
			}
		}
		for _, seg := range cr.Segments {
			if !dockIDs[seg.From] || !dockIDs[seg.To] || seg.From == seg.To || seg.DurationS <= 0 {
				return fmt.Errorf("content: cruise %s has invalid segment %s->%s", cr.ID, seg.From, seg.To)
			}
			if seg.AudioID != "" && !voiceIDs[seg.AudioID] {
				return fmt.Errorf("content: cruise segment %s->%s references unknown voice %s", seg.From, seg.To, seg.AudioID)
			}
		}
	}
	for id, g := range p.Minigames {
		if g.DurationS <= 0 || len(g.RewardBands) == 0 || g.DailyRewardedRounds < 0 {
			return fmt.Errorf("content: minigame %s has invalid timing or reward bands", id)
		}
		for _, f := range g.Foods {
			if !foodIDs[f] {
				return fmt.Errorf("content: minigame %s references unknown food %s", id, f)
			}
		}
		fishSeen := map[string]bool{}
		for _, f := range g.Fish {
			if f.ID == "" || f.Name == "" || f.Rarity == "" {
				return fmt.Errorf("content: minigame %s has fish with empty id/name/rarity", id)
			}
			if fishSeen[f.ID] {
				return fmt.Errorf("content: minigame %s has duplicate fish id %s", id, f.ID)
			}
			fishSeen[f.ID] = true
		}
		if g.Hotspot != nil {
			if _, ok := ParseClockMinutes(g.Hotspot.Start); !ok {
				return fmt.Errorf("content: minigame %s hotspot start invalid", id)
			}
			if _, ok := ParseClockMinutes(g.Hotspot.End); !ok {
				return fmt.Errorf("content: minigame %s hotspot end invalid", id)
			}
			if g.Hotspot.Multiplier < 1 {
				return fmt.Errorf("content: minigame %s hotspot multiplier must be >= 1", id)
			}
		}
	}
	for _, e := range p.ExtraPOIs {
		groups = append(groups, []string{e.ID})
	}
	couponIDs := map[string]bool{}
	for _, cp := range p.MerchantCoupons {
		if err := add(cp.ID); err != nil {
			return err
		}
		if cp.Reward <= 0 {
			return fmt.Errorf("content: coupon %s reward must be > 0", cp.ID)
		}
		couponIDs[cp.ID] = true
	}
	for _, sr := range p.SuburbanRoutes {
		if err := add(sr.ID); err != nil {
			return err
		}
		if sr.Reward < 0 || len(sr.Question.Options) < 2 || sr.Question.AnswerIndex < 0 || sr.Question.AnswerIndex >= len(sr.Question.Options) {
			return fmt.Errorf("content: suburban route %s has invalid reward or question", sr.ID)
		}
	}
	for _, tp := range p.TourismPasses {
		if err := add(tp.ID); err != nil {
			return err
		}
		if tp.Price < 0 || len(tp.Coupons) == 0 {
			return fmt.Errorf("content: pass %s needs non-negative price and coupons", tp.ID)
		}
		for _, cid := range tp.Coupons {
			if !couponIDs[cid] {
				return fmt.Errorf("content: pass %s references unknown coupon %s", tp.ID, cid)
			}
		}
	}
	for _, t := range p.Titles {
		groups = append(groups, []string{t.ID})
	}
	fishingFishIDs := map[string]bool{}
	for _, f := range p.Minigames["mg_fishing"].Fish {
		fishingFishIDs[f.ID] = true
	}
	for _, x := range p.FishingSpots {
		groups = append(groups, []string{x.ID})
		for _, sl := range x.Slots {
			if sl.ID == "" {
				return fmt.Errorf("content: fishing spot %s has slot with empty id", x.ID)
			}
			if err := add(sl.ID); err != nil {
				return fmt.Errorf("content: fishing slot %s: %w", sl.ID, err)
			}
			if sl.Name == "" || sl.Intro == "" {
				return fmt.Errorf("content: fishing slot %s missing name or intro", sl.ID)
			}
			if len(sl.Fish) < 5 {
				return fmt.Errorf("content: fishing slot %s needs at least 5 fish", sl.ID)
			}
			seen := map[string]bool{}
			for _, fid := range sl.Fish {
				if seen[fid] {
					return fmt.Errorf("content: fishing slot %s has duplicate fish %s", sl.ID, fid)
				}
				seen[fid] = true
				if !fishingFishIDs[fid] {
					return fmt.Errorf("content: fishing slot %s references unknown fish %s", sl.ID, fid)
				}
			}
		}
	}
	for _, x := range p.RiddleSpots {
		groups = append(groups, []string{x.ID})
	}
	for _, g := range groups {
		if err := add(g[0]); err != nil {
			return err
		}
	}
	if p.Journal.Reward < 0 {
		return fmt.Errorf("content: journal reward must be >= 0")
	}
	titleIDs := map[string]bool{}
	for _, t := range p.Titles {
		titleIDs[t.ID] = true
	}
	for _, m := range p.Journal.Milestones {
		if m.Count <= 0 && !m.All {
			return fmt.Errorf("content: journal milestone %s needs count > 0 or all", m.TitleID)
		}
		if !titleIDs[m.TitleID] {
			return fmt.Errorf("content: journal milestone references unknown title %s", m.TitleID)
		}
	}
	for _, t := range p.LandmarkTasks {
		if !landmarkIDs[t.LandmarkID] || !stampIDs[t.StampID] {
			return fmt.Errorf("content: task %s has bad reference", t.ID)
		}
		if len(t.Questions) == 0 || t.PassCorrect > len(t.Questions) {
			return fmt.Errorf("content: task %s invalid questions", t.ID)
		}
		for _, q := range t.Questions {
			if q.AnswerIndex < 0 || q.AnswerIndex >= len(q.Options) {
				return fmt.Errorf("content: task %s answer out of range", t.ID)
			}
		}
	}
	return nil
}

func (p *Pack) Stamp(id string) (Stamp, bool) {
	for _, s := range p.Stamps {
		if s.ID == id {
			return s, true
		}
	}
	return Stamp{}, false
}

func (p *Pack) Quest(id string) (Quest, bool) {
	for _, q := range p.Quests {
		if q.ID == id {
			return q, true
		}
	}
	return Quest{}, false
}

func (p *Pack) Vehicle(id string) (Vehicle, bool) {
	for _, v := range p.Vehicles {
		if v.ID == id {
			return v, true
		}
	}
	return Vehicle{}, false
}

func (p *Pack) Apartment(id string) (Apartment, bool) {
	for _, a := range p.Apartments {
		if a.ID == id {
			return a, true
		}
	}
	return Apartment{}, false
}

func (p *Pack) ShopItem(id string) (ShopItem, bool) {
	for _, it := range p.Shop {
		if it.ItemID == id {
			return it, true
		}
	}
	return ShopItem{}, false
}

func (p *Pack) Station(id string) (Station, bool) {
	for _, s := range p.Metro.Stations {
		if s.ID == id {
			return s, true
		}
	}
	return Station{}, false
}

// RibableSegment returns the rideable segment for from->to.
func (p *Pack) RideableSegment(from, to string) (MetroSegment, bool) {
	for _, s := range p.Metro.RideableSegments {
		if s.From == from && s.To == to {
			return s, true
		}
	}
	return MetroSegment{}, false
}

func (p *Pack) Event(id string) (Event, bool) {
	for _, e := range p.Events {
		if e.ID == id {
			return e, true
		}
	}
	return Event{}, false
}

// UnlockedMVPStampIDs returns the six stamps live in the MVP.
func (p *Pack) UnlockedMVPStampIDs() []string {
	out := []string{}
	for _, s := range p.Stamps {
		if s.UnlockedInMVP {
			out = append(out, s.ID)
		}
	}
	sort.Strings(out)
	return out
}

// DefaultUniformIDs returns the school uniforms granted at registration.
func (p *Pack) DefaultUniformIDs() []string {
	out := []string{}
	for _, u := range p.Uniforms {
		if u.IsDefaultOwned {
			out = append(out, u.ID)
		}
	}
	return out
}

// DefaultVehicles returns default owned vehicle ids.
func (p *Pack) DefaultVehicles() []string {
	out := []string{}
	for _, v := range p.Vehicles {
		if v.IsDefaultOwned {
			out = append(out, v.ID)
		}
	}
	return out
}

// DefaultApartments returns default owned apartment ids.
func (p *Pack) DefaultApartments() []string {
	out := []string{}
	for _, a := range p.Apartments {
		if a.IsDefaultOwned {
			out = append(out, a.ID)
		}
	}
	return out
}

// ParseClockMinutes parses an HH:MM wall-clock string into minutes since midnight.
func ParseClockMinutes(v string) (int, bool) {
	if len(v) != 5 || v[2] != ':' {
		return 0, false
	}
	for _, i := range [4]int{0, 1, 3, 4} {
		if v[i] < '0' || v[i] > '9' {
			return 0, false
		}
	}
	h := int(v[0]-'0')*10 + int(v[1]-'0')
	m := int(v[3]-'0')*10 + int(v[4]-'0')
	if h > 23 || m > 59 {
		return 0, false
	}
	return h*60 + m, true
}

// CruiseByDocks returns the cruise and segment matching a directed dock pair.
func (p *Pack) CruiseByDocks(from, to string) (Cruise, CruiseSegment, CruiseDock, CruiseDock, bool) {
	for _, cr := range p.Cruises {
		var fromDock, toDock CruiseDock
		foundFrom, foundTo := false, false
		for _, d := range cr.Docks {
			if d.ID == from {
				fromDock, foundFrom = d, true
			}
			if d.ID == to {
				toDock, foundTo = d, true
			}
		}
		if !foundFrom || !foundTo || from == to {
			continue
		}
		for _, seg := range cr.Segments {
			if seg.From == from && seg.To == to {
				return cr, seg, fromDock, toDock, true
			}
		}
	}
	return Cruise{}, CruiseSegment{}, CruiseDock{}, CruiseDock{}, false
}

// Uniform returns the school uniform definition by id.
func (p *Pack) Uniform(id string) (Uniform, bool) {
	for _, u := range p.Uniforms {
		if u.ID == id {
			return u, true
		}
	}
	return Uniform{}, false
}

// TengwanggePoemTask finds the poem task.
func (p *Pack) TengwanggePoemTask() (LandmarkTask, bool) {
	for _, t := range p.LandmarkTasks {
		if t.ID == "task_tengwangge_poem" {
			return t, true
		}
	}
	return LandmarkTask{}, false
}

func (p *Pack) TourismPassByID(id string) (TourismPass, bool) {
	for _, tp := range p.TourismPasses {
		if tp.ID == id {
			return tp, true
		}
	}
	return TourismPass{}, false
}

func (p *Pack) MerchantCouponByID(id string) (MerchantCoupon, bool) {
	for _, cp := range p.MerchantCoupons {
		if cp.ID == id {
			return cp, true
		}
	}
	return MerchantCoupon{}, false
}

func (p *Pack) SuburbanRouteByID(id string) (SuburbanRoute, bool) {
	for _, sr := range p.SuburbanRoutes {
		if sr.ID == id {
			return sr, true
		}
	}
	return SuburbanRoute{}, false
}

// JournalSpotIDs returns every discoverable 洪城手记 spot id. It mirrors the
// client's map POI catalog (web/src/game/journal.ts).
func (p *Pack) JournalSpotIDs() map[string]bool {
	out := map[string]bool{}
	add := func(id string) { out[id] = true }
	for _, x := range p.Landmarks {
		add(x.ID)
	}
	for _, x := range p.Streets {
		add(x.ID)
	}
	for _, x := range p.Foods {
		add(x.ID)
	}
	for _, x := range p.EarlyStalls {
		add(x.ID)
	}
	for _, x := range p.Metro.Stations {
		add(x.ID)
	}
	for _, x := range p.NightMarkets {
		add(x.ID)
	}
	for _, cr := range p.Cruises {
		for _, d := range cr.Docks {
			add(d.ID)
		}
	}
	for _, x := range p.FishingSpots {
		add(x.ID)
	}
	for _, x := range p.RiddleSpots {
		add(x.ID)
	}
	for _, x := range p.Crossings {
		add(x.ID)
	}
	return out
}

// JournalSpot reports whether id is a discoverable journal spot.
func (p *Pack) JournalSpot(id string) bool {
	return p.JournalSpotIDs()[id]
}

// TeleportPoiRadiusM is the maximum distance between a teleport landing point
// and its map POI anchor (or crossing segment). resolveTeleportTarget in
// web/src/game/mapModel.ts searches rings up to 340 m around approach offsets,
// so 500 m accepts every client-computed landing while rejecting coordinates
// that belong to somewhere else.
const TeleportPoiRadiusM = 500

// TeleportPoiValid reports whether id is a teleportable map POI and (x, z) is a
// plausible landing point for it. Point POIs are checked against their anchor;
// bridges and the tunnel are checked against their crossing segment.
func (p *Pack) TeleportPoiValid(id string, x, z float64) bool {
	if math.IsNaN(x) || math.IsNaN(z) || math.IsInf(x, 0) || math.IsInf(z, 0) {
		return false
	}
	nearPos := func(pos Pos) bool {
		return math.Hypot(x-pos.X, z-pos.Z) <= TeleportPoiRadiusM
	}
	for _, v := range p.Landmarks {
		if v.ID == id {
			return nearPos(v.Pos)
		}
	}
	for _, v := range p.Streets {
		if v.ID == id {
			return nearPos(v.Pos)
		}
	}
	for _, v := range p.Foods {
		if v.ID == id {
			return nearPos(v.Pos)
		}
	}
	for _, v := range p.EarlyStalls {
		if v.ID == id {
			return nearPos(v.Pos)
		}
	}
	for _, v := range p.Metro.Stations {
		if v.ID == id {
			return nearPos(v.Pos)
		}
	}
	for _, v := range p.NightMarkets {
		if v.ID == id {
			return nearPos(v.Pos)
		}
	}
	for _, cr := range p.Cruises {
		for _, d := range cr.Docks {
			if d.ID == id {
				return nearPos(d.Pos)
			}
		}
	}
	for _, v := range p.FishingSpots {
		if v.ID == id {
			return nearPos(v.Pos)
		}
	}
	for _, v := range p.RiddleSpots {
		if v.ID == id {
			return nearPos(v.Pos)
		}
	}
	for _, v := range p.Crossings {
		if v.ID == id {
			return distToSegment(x, z, v.Trigger.X1, v.Trigger.Z1, v.Trigger.X2, v.Trigger.Z2) <= TeleportPoiRadiusM
		}
	}
	return false
}

func distToSegment(px, pz, x1, z1, x2, z2 float64) float64 {
	dx, dz := x2-x1, z2-z1
	l2 := dx*dx + dz*dz
	if l2 == 0 {
		return math.Hypot(px-x1, pz-z1)
	}
	t := ((px-x1)*dx + (pz-z1)*dz) / l2
	if t < 0 {
		t = 0
	} else if t > 1 {
		t = 1
	}
	return math.Hypot(px-(x1+t*dx), pz-(z1+t*dz))
}

// JournalTitleFor returns the highest milestone title reached at count
// discoveries, or "" when no milestone qualifies.
func (p *Pack) JournalTitleFor(count int) string {
	total := len(p.JournalSpotIDs())
	picked := ""
	for _, m := range p.Journal.Milestones {
		reached := m.Count > 0 && count >= m.Count
		if m.All {
			reached = total > 0 && count >= total
		}
		if reached {
			picked = m.TitleID
		}
	}
	return picked
}

// FishingSpotSlot resolves a fishing spot and one of its slots by id.
func (p *Pack) FishingSpotSlot(spotID, slotID string) (FishingSpot, FishingSlot, bool) {
	for _, sp := range p.FishingSpots {
		if sp.ID != spotID {
			continue
		}
		for _, sl := range sp.Slots {
			if sl.ID == slotID {
				return sp, sl, true
			}
		}
		return FishingSpot{}, FishingSlot{}, false
	}
	return FishingSpot{}, FishingSlot{}, false
}

// FishingFish returns a fish definition from the mg_fishing compendium.
func (p *Pack) FishingFish(id string) (FishDef, bool) {
	g, ok := p.Minigames["mg_fishing"]
	if !ok {
		return FishDef{}, false
	}
	for _, f := range g.Fish {
		if f.ID == id {
			return f, true
		}
	}
	return FishDef{}, false
}

func fnv1a32(s string) uint32 {
	h := fnv.New32a()
	_, _ = h.Write([]byte(s))
	return h.Sum32()
}

// DailyFishingFish selects the deterministic daily pool for a spot slot:
// min(5, len(pool)) fish ordered by fnv1a32(day|spot|slot|fish) ascending,
// tie-broken by fish id. The input slice is never mutated.
func DailyFishingFish(pool []string, day, spotID, slotID string) []string {
	if len(pool) == 0 {
		return []string{}
	}
	type keyed struct {
		hash uint32
		id   string
	}
	items := make([]keyed, 0, len(pool))
	seen := make(map[string]struct{}, len(pool))
	for _, id := range pool {
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		items = append(items, keyed{hash: fnv1a32(day + "|" + spotID + "|" + slotID + "|" + id), id: id})
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].hash != items[j].hash {
			return items[i].hash < items[j].hash
		}
		return items[i].id < items[j].id
	})
	k := 5
	if len(items) < k {
		k = len(items)
	}
	out := make([]string, k)
	for i := 0; i < k; i++ {
		out[i] = items[i].id
	}
	return out
}
