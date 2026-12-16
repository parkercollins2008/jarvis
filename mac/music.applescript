-- Controls the Music app. Usage: osascript music.applescript <command> [argument]
--   play | pause | next | previous | now | volume <0-100> | playlist <name> | search <text>
on run argv
	set cmd to item 1 of argv
	set arg to ""
	if (count of argv) > 1 then set arg to item 2 of argv
	tell application "Music"
		if cmd is "play" then
			play
		else if cmd is "pause" then
			pause
		else if cmd is "next" then
			next track
		else if cmd is "previous" then
			previous track
		else if cmd is "volume" then
			set sound volume to (arg as integer)
			return "Volume " & sound volume
		else if cmd is "playlist" then
			set matches to (every user playlist whose name contains arg)
			if matches is {} then return "NOTFOUND No playlist matching " & arg
			play item 1 of matches
		else if cmd is "search" then
			set found to (every track of library playlist 1 whose name contains arg or artist contains arg or album contains arg)
			if found is {} then return "NOTFOUND Nothing in the library matching " & arg
			play item 1 of found
		end if
		if player state is stopped then return "Stopped"
		try
			set t to current track
			return (player state as text) & ": " & (name of t) & " by " & (artist of t)
		on error
			return (player state as text)
		end try
	end tell
end run
