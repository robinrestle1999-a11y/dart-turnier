-- 32 Testspieler (gemeinsame Datenbank, is_test = true). Mehrfach ausführbar: legt nur fehlende an.
insert into public.players (name, nickname, walkon_song, is_test)
select v.name, v.nick, v.song, true
from (values
 ('Test Anton','Toni','Eye of the Tiger'),('Test Berta','Bertl','Jump'),('Test Carlo','Carlito','Thunderstruck'),('Test Doris','Dodo',null),
 ('Test Egon','Eggi','Sweet Caroline'),('Test Frieda','Fritzi',null),('Test Gustav','Gusti','Seven Nation Army'),('Test Hanna','Hanni',null),
 ('Test Ingo','Ingolf','Chase the Sun'),('Test Jule','Julchen',null),('Test Karl','Kalle','Highway to Hell'),('Test Lotte','Lottchen',null),
 ('Test Moritz','Mo','We Will Rock You'),('Test Nina','Nini',null),('Test Otto','Otti','Don''t Stop Me Now'),('Test Paula','Pauli',null),
 ('Test Quirin','Quiri','Livin'' on a Prayer'),('Test Rosa','Rosi',null),('Test Sepp','Seppi','Atemlos'),('Test Tilda','Tilli',null),
 ('Test Udo','Udi','Mr. Brightside'),('Test Vera','Veri',null),('Test Willi','Willo','Country Roads'),('Test Xenia','Xeni',null),
 ('Test Yannik','Yanni','Bring Me to Life'),('Test Zora','Zori',null),('Test Alfons','Alfi','Final Countdown'),('Test Bruno','Bru',null),
 ('Test Clara','Clari','Wonderwall'),('Test Dieter','Didi',null),('Test Elsa','Elsi','Hells Bells'),('Test Ferdi','Ferdl',null)
) as v(name, nick, song)
where not exists (select 1 from public.players p where p.name = v.name and p.tournament_id is null);
